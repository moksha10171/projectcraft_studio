/**
 * I2C devices on the Uno's TWI bus (A4 = SDA, A5 = SCL): a 16x2 character LCD behind a PCF8574 backpack, as driven
 * by LiquidCrystal_I2C, and an SSD1306 OLED (128x64 or 128x32), as driven by Adafruit_SSD1306 or U8g2.
 *
 * The models follow the chips' datasheets at the level a sketch can observe: what the screen shows. Timing, contrast
 * and the analog side of the display are not modelled. A transfer to an address with no device is not acknowledged,
 * as on real hardware, so Wire.endTransmission() returns 2 instead of the sketch hanging.
 */
import type { AVRTWI, TWIEventHandler } from 'avr8js'

export interface I2CDevice {
  readonly address: number
  /** Called after the device acknowledged its address. */
  begin(write: boolean): void
  /** A byte from the controller. Returns whether the device acknowledges it. */
  write(byte: number): boolean
  /** A byte for the controller. */
  read(): number
  end(): void
}

export class I2CBus implements TWIEventHandler {
  private current: I2CDevice | null = null
  /** Addresses the sketch tried that no device answered, for the run report. */
  readonly unanswered = new Set<number>()

  constructor(private readonly twi: AVRTWI, readonly devices: I2CDevice[]) {}

  start() { this.twi.completeStart() }
  stop() { this.current?.end(); this.current = null; this.twi.completeStop() }
  connectToSlave(address: number, write: boolean) {
    this.current?.end()
    this.current = this.devices.find(device => device.address === address) ?? null
    if (this.current) this.current.begin(write)
    else this.unanswered.add(address)
    this.twi.completeConnect(this.current !== null)
  }
  writeByte(value: number) { this.twi.completeWrite(this.current ? this.current.write(value) : false) }
  readByte() { this.twi.completeRead(this.current ? this.current.read() : 0xff) }
}

// HD44780 character ROM A00 matches ASCII from 0x20 to 0x7D; a few codes above differ.
const ROM: Record<number, string> = { 0x5c: '¥', 0x7e: '→', 0x7f: '←', 0xdf: '°', 0xe4: 'µ', 0xf4: 'Ω', 0xff: '█' }
export const lcdCharacter = (code: number) => code < 8 ? '▒' : ROM[code] ?? (code >= 0x20 && code < 0x7e ? String.fromCharCode(code) : '?')

export interface LcdState { kind: 'lcd'; address: number; lines: string[]; codes: number[][]; on: boolean; backlight: boolean; cursor: { row: number; column: number } | null }

/** A 16x2 HD44780 LCD behind a PCF8574: P0 = RS, P1 = RW, P2 = E, P3 = backlight, P4..P7 = D4..D7. */
export class Lcd1602 implements I2CDevice {
  readonly columns = 16
  readonly rows = 2
  private ddram = new Uint8Array(0x80).fill(0x20)
  private cgram = new Uint8Array(64)
  private pins = 0
  private eightBit = true
  private high: number | null = null
  private address_ = 0
  private toCgram = false
  private increment = true
  private shiftDisplay = false
  private shift = 0
  private displayOn = false
  private cursorOn = false
  private twoLines = false
  /** Bumped on every visible change, so a caller can skip unchanged frames. */
  version = 0

  constructor(readonly address = 0x27) {}
  begin() {}
  end() {}
  read() { return this.pins }
  write(byte: number) {
    const fell = (this.pins & 0x04) && !(byte & 0x04)
    if ((this.pins ^ byte) & 0x08) this.version++ // Backlight switched.
    this.pins = byte
    if (fell && !(byte & 0x02)) this.latch(byte >> 4, (byte & 0x01) === 1)
    return true
  }

  private latch(nibble: number, data: boolean) {
    if (this.eightBit) {
      // In 8-bit mode only D7..D4 are wired, so the low half of the instruction reads as zero.
      if (!data) this.command(nibble << 4)
      return
    }
    if (this.high === null) { this.high = nibble; return }
    const value = (this.high << 4) | nibble
    this.high = null
    if (data) this.data(value)
    else this.command(value)
  }

  private command(value: number) {
    if (value & 0x80) { this.toCgram = false; this.address_ = value & 0x7f }
    else if (value & 0x40) { this.toCgram = true; this.address_ = value & 0x3f }
    else if (value & 0x20) { this.eightBit = (value & 0x10) !== 0; this.twoLines = (value & 0x08) !== 0; this.high = null }
    else if (value & 0x10) {
      const right = (value & 0x04) !== 0
      // A positive shift moves the visible window right, so the text appears to move left.
      if (value & 0x08) this.shift += right ? -1 : 1
      else this.address_ = this.step(this.address_, right)
    } else if (value & 0x08) { this.displayOn = (value & 0x04) !== 0; this.cursorOn = (value & 0x02) !== 0 || (value & 0x01) !== 0 }
    else if (value & 0x04) { this.increment = (value & 0x02) !== 0; this.shiftDisplay = (value & 0x01) !== 0 }
    else if (value & 0x02) { this.address_ = 0; this.shift = 0; this.toCgram = false }
    else if (value & 0x01) { this.ddram.fill(0x20); this.address_ = 0; this.shift = 0; this.increment = true; this.toCgram = false }
    this.version++
  }

  private step(address: number, forward: boolean) {
    if (!this.twoLines) return (address + (forward ? 1 : 79)) % 80
    // Two lines: 0x00..0x27 then 0x40..0x67, wrapping between them.
    const linear = (address & 0x40 ? 40 : 0) + (address & 0x3f) % 40
    const next = (linear + (forward ? 1 : 79)) % 80
    return next < 40 ? next : 0x40 + next - 40
  }

  private data(value: number) {
    if (this.toCgram) { this.cgram[this.address_] = value & 0x1f; this.address_ = (this.address_ + (this.increment ? 1 : 63)) & 0x3f }
    else {
      this.ddram[this.address_] = value
      this.address_ = this.step(this.address_, this.increment)
      if (this.shiftDisplay) this.shift += this.increment ? 1 : -1
    }
    this.version++
  }

  state(): LcdState {
    const codes = Array.from({ length: this.rows }, (_, row) => Array.from({ length: this.columns }, (_, column) => {
      const offset = ((column + this.shift) % 40 + 40) % 40
      return this.ddram[(row ? 0x40 : 0) + offset]
    }))
    const row = this.address_ & 0x40 ? 1 : 0, column = ((this.address_ & 0x3f) - this.shift + 40) % 40
    return {
      kind: 'lcd', address: this.address, codes, on: this.displayOn, backlight: (this.pins & 0x08) !== 0,
      lines: codes.map(line => line.map(lcdCharacter).join('')),
      cursor: this.cursorOn && !this.toCgram && column < this.columns ? { row, column } : null,
    }
  }
}

export interface OledState { kind: 'oled'; address: number; width: number; height: number; on: boolean; inverted: boolean; pixels: Uint8Array }

// Commands followed by argument bytes (SSD1306 datasheet, command table).
const ARGUMENTS: Record<number, number> = { 0x20: 1, 0x21: 2, 0x22: 2, 0x26: 6, 0x27: 6, 0x29: 5, 0x2a: 5, 0x81: 1, 0x8d: 1, 0xa3: 2, 0xa8: 1, 0xd3: 1, 0xd5: 1, 0xd9: 1, 0xda: 1, 0xdb: 1 }

/** An SSD1306 OLED controller over I2C, 128 columns by 64 or 32 rows. */
export class Ssd1306 implements I2CDevice {
  readonly width = 128
  private ram = new Uint8Array(128 * 8)
  private control: number | null = null
  private pending: number[] = []
  private mode = 2 // Page addressing after reset.
  private column = 0
  private page = 0
  private columns: [number, number] = [0, 127]
  private pages: [number, number] = [0, 7]
  private multiplex = 63
  private startLine = 0
  private offset = 0
  private remap = false
  private flipVertical = false
  private on = false
  private inverted = false
  private allOn = false
  version = 0

  constructor(readonly address = 0x3c, readonly height: 64 | 32 = 64) { this.multiplex = height - 1 }
  begin() { this.control = null }
  end() { this.control = null }
  read() { return this.on ? 0x03 : 0x43 } // Status byte: bit 6 is display off.

  write(byte: number) {
    if (this.control === null) { this.control = byte; return true }
    const data = (this.control & 0x40) !== 0
    if (this.control & 0x80) this.control = null // Co = 1: one byte, then a new control byte.
    if (data) this.store(byte)
    else this.command(byte)
    return true
  }

  private store(byte: number) {
    this.ram[this.page * 128 + this.column] = byte
    this.version++
    if (this.mode === 0) {
      if (++this.column > this.columns[1]) { this.column = this.columns[0]; if (++this.page > this.pages[1]) this.page = this.pages[0] }
    } else if (this.mode === 1) {
      if (++this.page > this.pages[1]) { this.page = this.pages[0]; if (++this.column > this.columns[1]) this.column = this.columns[0] }
    } else this.column = (this.column + 1) & 127
  }

  private command(byte: number) {
    if (this.pending.length) {
      this.pending.push(byte)
      if (this.pending.length - 1 < ARGUMENTS[this.pending[0]]) return
      const [code, ...args] = this.pending
      this.pending = []
      if (code === 0x20) this.mode = args[0] & 3
      else if (code === 0x21) { this.columns = [args[0] & 127, args[1] & 127]; this.column = this.columns[0] }
      else if (code === 0x22) { this.pages = [args[0] & 7, args[1] & 7]; this.page = this.pages[0] }
      else if (code === 0xa8) this.multiplex = Math.max(15, args[0] & 63)
      else if (code === 0xd3) this.offset = args[0] & 63
      this.version++
      return
    }
    if (byte in ARGUMENTS) { this.pending = [byte]; return }
    if (byte < 0x10) { if (this.mode === 2) this.column = (this.column & 0xf0) | byte }
    else if (byte < 0x20) { if (this.mode === 2) this.column = ((byte & 0x07) << 4) | (this.column & 0x0f) }
    else if (byte >= 0x40 && byte < 0x80) this.startLine = byte & 63
    else if (byte === 0xa0 || byte === 0xa1) this.remap = byte === 0xa1
    else if (byte === 0xa4 || byte === 0xa5) this.allOn = byte === 0xa5
    else if (byte === 0xa6 || byte === 0xa7) this.inverted = byte === 0xa7
    else if (byte === 0xae || byte === 0xaf) this.on = byte === 0xaf
    else if (byte >= 0xb0 && byte <= 0xb7) { if (this.mode === 2) this.page = byte & 7 }
    else if (byte === 0xc0 || byte === 0xc8) this.flipVertical = byte === 0xc8
    else return // Scrolling (0x2E, 0x2F) and other commands leave the image as it is.
    this.version++
  }

  /** What the panel shows, one bit per pixel, rows top to bottom, each row 16 bytes with the leftmost pixel in the high bit. */
  state(): OledState {
    const height = Math.min(this.height, this.multiplex + 1), pixels = new Uint8Array(this.width * height / 8)
    for (let y = 0; y < height; y++) {
      // Modules wire COM and SEG so that the libraries' usual setup (0xA1, 0xC8) shows RAM column 0, row 0 at the top left.
      const row = ((this.flipVertical ? y : height - 1 - y) + this.startLine + this.offset) & 63
      for (let x = 0; x < this.width; x++) {
        const column = this.remap ? x : 127 - x
        const lit = this.allOn || ((this.ram[(row >> 3) * 128 + column] >> (row & 7)) & 1) === 1
        if (lit !== this.inverted) pixels[y * 16 + (x >> 3)] |= 0x80 >> (x & 7)
      }
    }
    return { kind: 'oled', address: this.address, width: this.width, height, on: this.on, inverted: this.inverted, pixels }
  }
}

export type DisplayState = LcdState | OledState
export type Display = Lcd1602 | Ssd1306

/** The panel as text, two pixel rows per line, for the command-line report and the assistant. */
export function oledText(state: OledState): string[] {
  const lit = (x: number, y: number) => (state.pixels[y * 16 + (x >> 3)] & (0x80 >> (x & 7))) !== 0
  const lines: string[] = []
  for (let y = 0; y < state.height; y += 2) {
    let line = ''
    for (let x = 0; x < state.width; x++) { const top = lit(x, y), bottom = lit(x, y + 1); line += top ? (bottom ? '█' : '▀') : bottom ? '▄' : ' ' }
    lines.push(line.trimEnd())
  }
  return lines
}

/** A fresh display for one part of the circuit. */
export function createDisplay(spec: { kind: 'lcd' | 'oled'; address: number; height: 64 | 32 }): Display {
  return spec.kind === 'lcd' ? new Lcd1602(spec.address) : new Ssd1306(spec.address, spec.height)
}

/** Lit pixels as an SVG path, one rectangle per run of lit pixels in a row, in panel pixels. */
export function oledPath(state: OledState): string {
  let path = ''
  for (let y = 0; y < state.height; y++) {
    let start = -1
    for (let x = 0; x <= state.width; x++) {
      const lit = x < state.width && (state.pixels[y * 16 + (x >> 3)] & (0x80 >> (x & 7))) !== 0
      if (lit && start < 0) start = x
      else if (!lit && start >= 0) { path += `M${start} ${y}h${x - start}v1h${start - x}z`; start = -1 }
    }
  }
  return path
}

/** How many pixels are lit, for the accessible description of an OLED. */
export function litPixels(state: OledState): number {
  let count = 0
  for (const byte of state.pixels) for (let bits = byte; bits; bits &= bits - 1) count++
  return count
}

/** One line on what the display is and its state, for reports: "16x2 LCD at 0x27, backlight on". */
export function displaySummary(state: DisplayState): string {
  const address = `0x${state.address.toString(16).padStart(2, '0')}`
  if (state.kind === 'lcd') return `16x2 LCD at ${address}, ${state.on ? 'display on' : 'display off'}, backlight ${state.backlight ? 'on' : 'off'}`
  return `${state.width}x${state.height} OLED at ${address}, ${state.on ? 'display on' : 'display off'}${state.inverted ? ', inverted' : ''}`
}

/** What the display shows as text: the LCD's two lines, or the OLED drawn with half-block characters. Empty when it is off. */
export function displayLines(state: DisplayState): string[] {
  if (!state.on) return []
  return state.kind === 'lcd' ? state.lines.map(line => line.trimEnd()) : oledText(state)
}
