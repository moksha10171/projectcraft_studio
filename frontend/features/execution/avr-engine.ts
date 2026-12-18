/** ATmega328P execution adapter. CPU/peripheral emulation is provided by AVR8js (MIT). */
import { avrInstruction, CPU, AVRADC, adcConfig, AVRIOPort, AVRTimer, AVRTWI, AVRUSART, portBConfig, portCConfig, portDConfig, timer0Config, timer1Config, timer2Config, twiConfig, usart0Config, PinState } from 'avr8js'
import type { TraceEvent } from '../project/types'
import type { Engine } from './engine'
import { I2CBus, type Display, type DisplayState } from './i2c'
import type { BusSensor } from './i2c-sensors'
import { DHT_START_US, dhtBytes, dhtWaveform, ECHO_DELAY_US, echoMicros, type ClimateKind } from '../circuit/sensors'
import { uartText } from './uart-text'
import { CLICK_LEVELS, CLICK_STEP_US, MAX_CLICKS } from '../circuit/controls'

export function decodeHex(hex: string): Uint16Array {
  const bytes = new Uint8Array(32768)
  let base = 0, ended = false
  for (const line of hex.trim().split(/\r?\n/)) {
    if (!/^:[0-9a-f]+$/i.test(line) || line.length % 2 !== 1) throw new Error('Invalid Intel HEX record')
    const record = Uint8Array.from(line.slice(1).match(/../g)!.map(v => parseInt(v, 16)))
    const length = record[0]
    if (record.length !== length + 5 || record.reduce((sum, b) => sum + b, 0) % 256 !== 0) throw new Error('Intel HEX checksum mismatch')
    const address = (record[1] << 8) | record[2], type = record[3]
    if (type === 0) {
      if (base + address + length > bytes.length) throw new Error('Firmware exceeds Uno flash')
      bytes.set(record.slice(4, 4 + length), base + address)
    } else if (type === 1) { ended = true; break }
    else if (type === 4 && length === 2) base = ((record[4] << 8) | record[5]) * 65536
    else if (type === 2 && length === 2) base = ((record[4] << 8) | record[5]) * 16
    else if (type !== 3 && type !== 5) throw new Error('Unsupported Intel HEX record')
  }
  if (!ended) throw new Error('Firmware has no end record')
  return new Uint16Array(bytes.buffer)
}

const RX_LIMIT = 1024 // Typed bytes waiting for the sketch to read them.
const PENDING_LIMIT = 4000 // Events kept between two drain() calls; the rest are counted as dropped.
const range = (prefix: string, from: number, count: number) => Array.from({ length: count }, (_, i) => `${prefix}${from + i}`)
/** Arduino pin names of each port's bits, and the address of its direction register. */
const PORT_PINS = {
  B: { pins: range('D', 8, 6), ddrAddress: portBConfig.DDR },
  C: { pins: range('A', 0, 6), ddrAddress: portCConfig.DDR },
  D: { pins: range('D', 0, 8), ddrAddress: portDConfig.DDR },
}

export class UnoEngine implements Engine {
  readonly cpu: CPU
  readonly ports: { B: AVRIOPort; C: AVRIOPort; D: AVRIOPort }
  readonly usart: AVRUSART
  readonly adc: AVRADC
  /** The TWI bus on A4 (SDA) and A5 (SCL), with the displays and sensors in the circuit. */
  readonly i2c: I2CBus
  readonly clockHz = 16_000_000
  readonly states: Record<string, number> = {}
  private pending: TraceEvent[] = []
  dropped = 0
  // Per-pin time spent high since the last levels() call, in CPU cycles (independent of the trace cap).
  private frameStart = 0
  private highCycles: Record<string, number> = {}
  private highSince: Record<string, number> = {}
  private incoming: number[] = []
  private feeding = false
  /** Input pins something in the circuit drives (a button), as `${port}${bit}`. The rest follow their pull-up. */
  private driven = new Set<string>()
  /** Ultrasonic distance sensors by TRIG pin name: their ECHO pin, distance, when TRIG last rose, and whether a ping is under way. */
  private rangers = new Map<string, { echo: number; cm: number; rose: number; busy: boolean }>()
  /** DHT sensors by data pin name: the pin, model, reading, when the board started holding the line low, and whether a reply is under way. */
  private climates = new Map<string, { pin: number; kind: ClimateKind; celsius: number; humidity: number; lowSince: number; busy: boolean }>()
  /** Rotary encoders by CLK pin: their DT pin, the clicks turned so far, clicks still to play out (signed) and whether one is playing. */
  private encoders = new Map<number, { dt: number; steps: number; owed: number; busy: boolean }>()

  constructor(hex: string, private readonly screens: Display[] = [], sensors: BusSensor[] = []) {
    this.cpu = new CPU(decodeHex(hex), 2048) // ATmega328P SRAM; AVR8js defaults to a larger device.
    new AVRTimer(this.cpu, timer0Config)
    new AVRTimer(this.cpu, timer1Config)
    new AVRTimer(this.cpu, timer2Config)
    this.ports = { B: new AVRIOPort(this.cpu, portBConfig), C: new AVRIOPort(this.cpu, portCConfig), D: new AVRIOPort(this.cpu, portDConfig) }
    this.usart = new AVRUSART(this.cpu, usart0Config, this.clockHz)
    // Without an ADC peripheral, analogRead() would wait forever for the conversion-complete flag.
    this.adc = new AVRADC(this.cpu, adcConfig)
    // Without a TWI peripheral, Wire.endTransmission() would wait forever for the transfer-complete flag.
    const twi = new AVRTWI(this.cpu, twiConfig, this.clockHz)
    this.i2c = new I2CBus(twi, [...screens, ...sensors])
    twi.eventHandler = this.i2c
    // Sent bytes are UTF-8, so ° or é shows as one character, at the time its last byte went out.
    const text = uartText()
    this.usart.onByteTransmit = byte => { const serial = text(byte); if (serial) this.push({ timeUs: this.timeUs, serial }) }
    for (const [name, port] of Object.entries(this.ports)) {
      const { pins, ddrAddress } = PORT_PINS[name as keyof typeof PORT_PINS], keys = pins.map((_, bit) => `${name}${bit}`)
      // AVR8js calls this on every write that changes the port's output or direction. Only bits that changed can
      // change a pin's state, so the rest are skipped: a sketch that toggles a pin millions of times a second
      // spends most of its time here.
      let lastValue = 0, lastDdr = 0
      port.addListener(portValue => {
        const ddr = this.cpu.data[ddrAddress]
        let changed = ((portValue ^ lastValue) | (ddr ^ lastDdr)) & ((1 << pins.length) - 1)
        lastValue = portValue; lastDdr = ddr
        for (let bit = 0; changed; bit++, changed >>= 1) {
          if (!(changed & 1)) continue
          const pin = pins[bit]
          const state = port.pinState(bit)
          if (this.climates.has(pin)) this.hostLine(pin, state)
          // AVR8js leaves an undriven input low. On the chip, INPUT_PULLUP makes an unconnected pin read HIGH.
          if (state === PinState.InputPullUp && !this.driven.has(keys[bit])) port.setPin(bit, true)
          if (state !== PinState.High && state !== PinState.Low) continue
          const value = state === PinState.High ? 1 : 0
          if (this.states[pin] === value) continue
          this.track(pin, value); this.states[pin] = value
          if (this.rangers.has(pin)) this.trigger(pin, value)
          // Counted without building an event once the buffer is full, as push() would.
          if (this.pending.length < PENDING_LIMIT) this.pending.push({ timeUs: this.timeUs, pin, value })
          else this.dropped++
        }
      })
    }
  }
  get timeUs() { return this.cpu.cycles / 16 }
  private track(pin: string, value: number) {
    const now = this.cpu.cycles
    if (value) this.highSince[pin] = now
    else if (this.states[pin] === 1) this.highCycles[pin] = (this.highCycles[pin] || 0) + now - Math.max(this.highSince[pin] ?? this.frameStart, this.frameStart)
  }
  /** Share of time (0–1) each pin was high since the previous call; PWM pins report their duty cycle. */
  levels(): Record<string, number> {
    const now = this.cpu.cycles, span = now - this.frameStart
    const result: Record<string, number> = {}
    if (span <= 0) return result
    for (const [pin, value] of Object.entries(this.states)) {
      let high = this.highCycles[pin] || 0
      if (value === 1) high += now - Math.max(this.highSince[pin] ?? this.frameStart, this.frameStart)
      result[pin] = Math.min(1, high / span)
    }
    this.highCycles = {}
    this.frameStart = now
    return result
  }
  private push(event: TraceEvent) {
    if (this.pending.length < PENDING_LIMIT) this.pending.push(event)
    else this.dropped++
  }
  input(pin: number, high: boolean, _driven = false) {
    if (pin < 0 || pin > 13) throw new Error('Unsupported digital input')
    const port = pin >= 8 ? this.ports.B : this.ports.D
    this.driven.add(`${pin >= 8 ? 'B' : 'D'}${pin >= 8 ? pin - 8 : pin}`)
    port.setPin(pin >= 8 ? pin - 8 : pin, high)
    if (this.states[`D${pin}`] !== (high ? 1 : 0)) this.track(`D${pin}`, high ? 1 : 0)
    this.states[`D${pin}`] = high ? 1 : 0
    this.push({ timeUs: this.timeUs, pin: `D${pin}`, value: high ? 1 : 0 })
  }
  /** Connect an ultrasonic distance sensor, or move its object: TRIG on D<trig>, ECHO on D<echo>, `cm` away. */
  ranger(trig: number, echo: number, cm: number) {
    for (const pin of [trig, echo]) if (!Number.isInteger(pin) || pin < 0 || pin > 13) throw new Error('A distance sensor needs TRIG and ECHO on D0–D13')
    const known = this.rangers.get(`D${trig}`)
    if (known && known.echo === echo) { known.cm = cm; return }
    this.rangers.set(`D${trig}`, { echo, cm, rose: -1, busy: false })
    this.input(echo, false, true)
  }
  /** TRIG held high for at least 10 µs, then let fall, starts a ping: ECHO goes high after the burst, for as long as sound takes there and back. */
  private trigger(pin: string, value: number) {
    const ranger = this.rangers.get(pin)!
    if (value) { ranger.rose = this.cpu.cycles; return }
    if (ranger.busy || ranger.rose < 0 || this.cpu.cycles - ranger.rose < 10 * 16) return
    ranger.busy = true
    this.cpu.addClockEvent(() => {
      this.input(ranger.echo, true, true)
      this.cpu.addClockEvent(() => { this.input(ranger.echo, false, true); ranger.busy = false }, echoMicros(ranger.cm) * 16)
    }, ECHO_DELAY_US * 16)
  }
  /** Connect a DHT11 or DHT22 with its data line on D<pin>, or change its reading. The module's pull-up holds the line high. */
  climate(pin: number, kind: ClimateKind, celsius: number, humidity: number) {
    if (!Number.isInteger(pin) || pin < 0 || pin > 13) throw new Error('A DHT sensor needs its data pin on D0–D13')
    const known = this.climates.get(`D${pin}`)
    if (known) { Object.assign(known, { kind, celsius, humidity }); return }
    this.climates.set(`D${pin}`, { pin, kind, celsius, humidity, lowSince: -1, busy: false })
    this.input(pin, true, true)
  }
  /**
   * The board's side of a DHT data line: holding it low for long enough (18 ms for a DHT11, 0.8 ms for a DHT22) and
   * then letting go asks for a reading, which the sensor sends as timed low and high levels.
   */
  private hostLine(name: string, state: PinState) {
    const sensor = this.climates.get(name)!
    if (state === PinState.Low) { if (sensor.lowSince < 0) sensor.lowSince = this.cpu.cycles; return }
    if (state === PinState.High) { sensor.lowSince = -1; return }
    if (sensor.lowSince < 0 || sensor.busy) return // An input already, or the sensor is talking.
    const held = this.cpu.cycles - sensor.lowSince
    sensor.lowSince = -1
    this.input(sensor.pin, true, true) // Let go: the pull-up raises the line.
    if (held < DHT_START_US[sensor.kind] * 16) return
    sensor.busy = true
    const steps = dhtWaveform(dhtBytes(sensor.kind, sensor.celsius, sensor.humidity))
    steps.forEach(([atUs, high], i) => this.cpu.addClockEvent(() => {
      this.input(sensor.pin, high, true)
      if (i === steps.length - 1) sensor.busy = false
    }, atUs * 16))
  }
  /** Connect a rotary encoder with CLK on D<clk> and DT on D<dt>, or turn it to `steps` clicks. Its pull-ups hold both high at rest. */
  encoder(clk: number, dt: number, steps: number) {
    for (const pin of [clk, dt]) if (!Number.isInteger(pin) || pin < 0 || pin > 13) throw new Error('A rotary encoder needs CLK and DT on D0–D13')
    const known = this.encoders.get(clk)
    if (!known || known.dt !== dt) {
      this.encoders.set(clk, { dt, steps, owed: 0, busy: false })
      this.input(clk, true, true); this.input(dt, true, true)
      return
    }
    known.owed = Math.max(-MAX_CLICKS, Math.min(MAX_CLICKS, known.owed + steps - known.steps))
    known.steps = steps
    this.click(clk)
  }
  /** Play out the next owed click as CLK and DT levels, a millisecond apart, then the one after it. */
  private click(clk: number) {
    const encoder = this.encoders.get(clk)
    if (!encoder || encoder.busy || !encoder.owed) return
    const levels = CLICK_LEVELS[encoder.owed > 0 ? 'clockwise' : 'anticlockwise']
    encoder.owed -= Math.sign(encoder.owed)
    encoder.busy = true
    levels.forEach(([clkHigh, dtHigh], i) => this.cpu.addClockEvent(() => {
      // Only the line that changes at this step is written, so the trace shows one edge per step.
      const [wasClk, wasDt] = i ? levels[i - 1] : [1, 1]
      if (clkHigh !== wasClk) this.input(clk, Boolean(clkHigh), true)
      if (dtHigh !== wasDt) this.input(encoder.dt, Boolean(dtHigh), true)
      if (i === levels.length - 1) { encoder.busy = false; this.click(clk) }
    }, (i + 1) * CLICK_STEP_US * 16))
  }
  /** Apply a voltage (0–5 V) to analog input A<channel>; the stimulus is recorded in the trace. */
  analog(channel: number, volts: number) {
    if (!Number.isInteger(channel) || channel < 0 || channel > 5) throw new Error('Unsupported analog input')
    if (!Number.isFinite(volts) || volts < 0 || volts > 5) throw new Error('Analog input must be between 0 and 5 V')
    const rounded = Math.round(volts * 1000) / 1000
    if (this.adc.channelValues[channel] === rounded) return
    this.adc.channelValues[channel] = rounded
    this.push({ timeUs: this.timeUs, pin: `A${channel}`, volts: rounded })
  }
  /**
   * Type into the sketch's UART. Bytes arrive at the sketch's baud rate once it has called Serial.begin(),
   * one at a time, each after the previous one was read.
   */
  serial(text: string): boolean {
    const bytes = new TextEncoder().encode(text)
    if (this.incoming.length + bytes.length > RX_LIMIT) return false
    this.incoming.push(...bytes)
    this.push({ timeUs: this.timeUs, rx: text })
    if (!this.feeding) this.feed()
    return true
  }
  private feed = () => {
    this.feeding = this.incoming.length > 0
    if (!this.feeding) return
    const unread = this.cpu.data[usart0Config.UCSRA] & 0x80 // RXC: the last byte has not been read yet.
    if (!unread && !this.usart.rxBusy && this.usart.writeByte(this.incoming[0])) this.incoming.shift()
    this.cpu.addClockEvent(this.feed, Math.max(1600, Math.round(this.clockHz * 10 / this.usart.baudRate))) // About one character time.
  }
  run(us: number) { this.advance(us * 16) }
  advance(cycles: number) {
    const end = this.cpu.cycles + cycles
    while (this.cpu.cycles < end) { avrInstruction(this.cpu); this.cpu.tick() }
  }
  drain() { const events = this.pending; this.pending = []; return events }
  /** What each display in the circuit shows now. */
  displays(): DisplayState[] { return this.screens.map(display => display.state()) }
}
