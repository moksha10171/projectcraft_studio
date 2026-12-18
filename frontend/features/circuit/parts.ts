/** The parts the Studio offers: their names, tray groups, starting values and what each board simulates of them. */
import type { Board, Part } from '../project/types'
import type { Point } from './layout'

export type PartKind = Part['kind']
export type PartCategory = 'Inputs' | 'Outputs' | 'Displays' | 'Sensors' | 'Passive'
export const PART_CATEGORIES: PartCategory[] = ['Inputs', 'Outputs', 'Displays', 'Sensors', 'Passive']

export interface PartInfo { kind: PartKind; label: string; category: PartCategory; value: string; keywords: string }

export const PART_CATALOG: PartInfo[] = [
  { kind: 'button', label: 'Push Button', category: 'Inputs', value: '', keywords: 'switch press tactile' },
  { kind: 'potentiometer', label: 'Potentiometer', category: 'Inputs', value: '10 kΩ', keywords: 'knob dial analog variable resistor' },
  { kind: 'joystick', label: 'Joystick', category: 'Inputs', value: '', keywords: 'analog thumbstick xy axis ky-023 gamepad' },
  { kind: 'encoder', label: 'Rotary Encoder', category: 'Inputs', value: '', keywords: 'knob dial ky-040 quadrature clicks turn' },
  { kind: 'led', label: 'LED', category: 'Outputs', value: '', keywords: 'light lamp diode' },
  { kind: 'buzzer', label: 'Passive Buzzer', category: 'Outputs', value: '', keywords: 'sound tone speaker piezo' },
  { kind: 'servo', label: 'Servo', category: 'Outputs', value: 'SG90', keywords: 'motor angle sg90' },
  { kind: 'relay', label: 'Relay Module', category: 'Outputs', value: 'Active High', keywords: 'switch mains coil srd-05vdc' },
  { kind: 'lcd', label: 'LCD 16x2', category: 'Displays', value: '0x27', keywords: 'screen text i2c 1602' },
  { kind: 'oled', label: 'OLED 128x64', category: 'Displays', value: '0x3C', keywords: 'screen ssd1306 i2c' },
  { kind: 'light', label: 'Light Sensor', category: 'Sensors', value: '500 lux', keywords: 'ldr photoresistor lux' },
  { kind: 'temperature', label: 'Temperature Sensor', category: 'Sensors', value: '24 °C', keywords: 'ntc thermistor heat' },
  { kind: 'motion', label: 'Motion Sensor', category: 'Sensors', value: '', keywords: 'pir presence' },
  { kind: 'distance', label: 'Distance Sensor', category: 'Sensors', value: '400 cm', keywords: 'ultrasonic hc-sr04 range sonar' },
  { kind: 'dht11', label: 'DHT11 Sensor', category: 'Sensors', value: '24 °C, 40 %', keywords: 'temperature humidity climate weather dht' },
  { kind: 'dht22', label: 'DHT22 Sensor', category: 'Sensors', value: '24 °C, 40 %', keywords: 'temperature humidity climate weather am2302 dht' },
  { kind: 'bme280', label: 'BME280 Sensor', category: 'Sensors', value: '0x76', keywords: 'temperature humidity pressure barometer weather altitude i2c bosch' },
  { kind: 'gas', label: 'Gas Sensor', category: 'Sensors', value: '0 %', keywords: 'mq-2 mq2 smoke lpg air quality' },
  { kind: 'flame', label: 'Flame Sensor', category: 'Sensors', value: '0 %', keywords: 'fire infrared ir ky-026' },
  { kind: 'sound', label: 'Sound Sensor', category: 'Sensors', value: '10 %', keywords: 'microphone mic noise clap ky-038' },
  { kind: 'soil', label: 'Soil Moisture Sensor', category: 'Sensors', value: '60 %', keywords: 'plant water garden fc-28 hygrometer' },
  { kind: 'rain', label: 'Rain Sensor', category: 'Sensors', value: '0 %', keywords: 'water drop weather fc-37 wet' },
  { kind: 'mpu6050', label: 'MPU-6050 Sensor', category: 'Sensors', value: '0x68', keywords: 'accelerometer gyroscope tilt imu motion gy-521 i2c' },
  { kind: 'resistor', label: 'Resistor', category: 'Passive', value: '330 Ω', keywords: 'ohm' },
]
export const PART_INFO = Object.fromEntries(PART_CATALOG.map(info => [info.kind, info])) as Record<PartKind, PartInfo>

/** Catalog entries whose name, group or keywords hold every word of the query. */
export function searchParts(query: string, category: PartCategory | 'All' = 'All'): PartInfo[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return PART_CATALOG.filter(info => (category === 'All' || info.category === category) && words.every(word => `${info.label} ${info.category} ${info.keywords}`.toLowerCase().includes(word)))
}

/** A new part of this kind, with an id that is unique in the circuit, placed at the given point or in the next free grid slot. */
export function newPart(kind: PartKind, parts: Part[], at?: Point): Part {
  const id = `${kind}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  const n = parts.length
  const place = at ? { x: Math.round(Math.max(0, Math.min(3800, at.x - 50))), y: Math.round(Math.max(0, Math.min(3800, at.y - 32))) } : { x: 460 + (n % 2) * 150, y: 100 + Math.floor(n / 2) * 150 }
  return { id, kind, label: PART_INFO[kind].label, value: PART_INFO[kind].value, ...place }
}

const NOTES: Record<PartKind, string> = {
  button: 'Pressing it joins its two pins. Hold Button presses it while the sketch runs.',
  potentiometer: 'With its ends on 5V and GND it divides the voltage: 0 % is pin 1, 100 % is pin 2.',
  led: 'Lights by the share of time its pin is on. Current and voltage are not calculated.',
  buzzer: 'Pitch comes from the pulse timing of the pin driving it. Loudness is not modelled.',
  servo: 'The angle comes from the pulse width on SIG. Wire VCC to 5V and GND to GND. Load is not modelled.',
  lcd: 'Shows what the board sends over I2C. Put its address in Value if it is not 0x27.',
  oled: 'Shows what the board sends over I2C. Put its address in Value if it is not 0x3C.',
  light: 'Set the light level with its slider. Wire VCC to 5V or 3V3 and GND to GND for the outputs to read.',
  temperature: 'Set the temperature with its slider. Wire VCC and GND for OUT to read.',
  motion: 'OUT stays high while Motion is on. A real module holds it for its delay time after the last movement.',
  distance: 'A pulse of 10 µs or more on TRIG sets ECHO high for 58 µs per centimetre on its slider.',
  dht11: 'Answers on SDA with the temperature and humidity on its sliders when the board holds SDA low for 18 ms. Wire VCC and GND.',
  dht22: 'Answers on SDA with the temperature and humidity on its sliders when the board holds SDA low for 1 ms. Wire VCC and GND.',
  bme280: 'Reports the temperature, humidity and pressure on its sliders over I2C. Put 0x77 in Value if SDO is high.',
  mpu6050: 'Reports the tilt on its sliders over I2C, held still. Wire AD0 to 5V for address 0x69.',
  resistor: 'An LED still lights through one resistor. Its value is not used in the simulation.',
  relay: 'Switches on while IN is high, or while IN is low when its Value is Active Low, as on many real modules. Wire VCC to 5V and GND to GND. Its contacts are not part of the circuit here.',
  joystick: 'Move it with its two sliders. HORZ reads the supply at the far left, VERT at the top. Press Stick joins SEL to GND.',
  encoder: 'Turn it a click at a time. Each click takes CLK and DT low and back, CLK first when clockwise. Press Knob joins SW to GND.',
  gas: 'Set the gas level with its slider. AO rises with it, and DO goes low past 50 %. Wire VCC and GND.',
  flame: 'Set the flame strength with its slider. AO falls as it grows, and DO goes low past 50 %. Wire VCC and GND.',
  sound: 'Set the loudness with its slider. AO rises with it, and DO goes low past 50 %. AO holds a steady level, not a sound wave.',
  soil: 'Set the soil moisture with its slider. AO falls as it gets wetter, and DO stays high while it is under 50 %. Wire VCC and GND.',
  rain: 'Set the wetness with its slider. AO falls as it gets wetter, and DO goes low past 50 %. Wire VCC and GND.',
}

/** On the Raspberry Pi the Python simulation drives GPIO only: no analog inputs and no I2C. A sensor module's DO still reads there. */
const PI_SIMULATED = new Set<PartKind>(['button', 'led', 'buzzer', 'servo', 'light', 'motion', 'distance', 'resistor', 'relay', 'gas', 'flame', 'sound', 'soil', 'rain'])
const PI_REASON: Partial<Record<PartKind, string>> = {
  potentiometer: 'The Raspberry Pi has no analog inputs, so the simulation does not read it.',
  temperature: 'The Raspberry Pi has no analog inputs, so the simulation does not read it.',
  lcd: 'I2C is not simulated on the Raspberry Pi yet, so the screen stays blank.',
  oled: 'I2C is not simulated on the Raspberry Pi yet, so the screen stays blank.',
  dht11: 'Its timed signal is not simulated on the Raspberry Pi yet, so readings fail there. Use the Uno.',
  dht22: 'Its timed signal is not simulated on the Raspberry Pi yet, so readings fail there. Use the Uno.',
  bme280: 'I2C is not simulated on the Raspberry Pi yet, so readings fail there. Use the Uno.',
  mpu6050: 'I2C is not simulated on the Raspberry Pi yet, so readings fail there. Use the Uno.',
  joystick: 'The Raspberry Pi has no analog inputs, so the simulation does not read it.',
  encoder: 'Turning it is not simulated on the Raspberry Pi yet. Use the Uno.',
}

export interface Simulation { simulated: boolean; note: string }

/** Whether a Run on this board brings the part to life, and one short line on how. */
export function partSimulation(kind: PartKind, board: Pick<Board, 'id' | 'emulator' | 'mode'>): Simulation {
  if (board.mode === 'raspberry-pi') return PI_SIMULATED.has(kind) ? { simulated: true, note: NOTES[kind] } : { simulated: false, note: PI_REASON[kind] ?? NOTES[kind] }
  if (board.id !== 'uno') return { simulated: false, note: 'This board builds here but does not run in the Studio. Switch to the Uno to simulate it.' }
  return { simulated: true, note: NOTES[kind] }
}
