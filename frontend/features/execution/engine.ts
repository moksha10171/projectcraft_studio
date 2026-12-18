/**
 * What the simulation worker needs from any execution engine. An engine owns a simulated clock and
 * reports what the program did as trace events; everything downstream (signals, plotter, VCD, recordings,
 * wiring, the assistant) consumes only this.
 */
import type { TraceEvent } from '../project/types'

export interface Engine {
  /** Current simulated time. */
  readonly timeUs: number
  /** Last known level (0/1) of each pin the program has driven or read. */
  readonly states: Record<string, number>
  /** Events that did not fit the retention buffer. */
  readonly dropped: number
  /** Advance simulated time. */
  run(us: number): void
  /** Events since the last call. */
  drain(): TraceEvent[]
  /** Share of time (0–1) each pin was high since the last call; PWM pins report their duty cycle. */
  levels(): Record<string, number>
  /**
   * An external part sets a digital input. `high` is the level it presents, or false when it pulls the pin low.
   * `driven` marks a sensor output that holds the pin high; a released button only lets go, so a pull-down still wins.
   */
  input(pin: number, high: boolean, driven?: boolean): void
  /** Optional: connect an ultrasonic distance sensor (TRIG and ECHO pins) or change how far its object is. */
  ranger?(trig: number, echo: number, cm: number): void
  /** Optional: connect a DHT11 or DHT22 on a data pin, or change the temperature and humidity it reports. */
  climate?(pin: number, kind: 'dht11' | 'dht22', celsius: number, humidity: number): void
  /** Optional: connect a rotary encoder (CLK and DT pins) or turn it to a number of clicks from the start. */
  encoder?(clk: number, dt: number, steps: number): void
  /** Optional: apply a voltage (0–5 V) to an analog input. Engines without an ADC leave this undefined. */
  analog?(channel: number, volts: number): void
  /** Text typed into the serial monitor. Returns false when the program is too far behind to take more. */
  serial(text: string): boolean
  /** True while the program is blocked waiting for typed input. */
  readonly waitingForInput?: boolean
  /** Set when the program stopped on its own (finished or crashed) with a message for the user. */
  readonly notice?: string
  /** The error the program stopped with, once simulated time has reached it. Engines that cannot fail leave this undefined. */
  readonly error?: string
}
