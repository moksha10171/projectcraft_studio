import assert from 'node:assert/strict'
import test from 'node:test'
import { UnoEngine } from '../features/execution/avr-engine'
import { Lcd1602, Ssd1306, createDisplay, displayLines, displaySummary, litPixels, oledPath, oledText, type I2CDevice } from '../features/execution/i2c'
import { twiProgram } from './twi-firmware'

// The byte sequences LiquidCrystal_I2C sends through the PCF8574 (P2 = enable, P3 = backlight, P0 = register select).
function lcdDriver(lcd: Lcd1602) {
  const BACKLIGHT = 0x08, EN = 0x04, RS = 0x01
  const nibble = (value: number) => { lcd.write(value | BACKLIGHT); lcd.write(value | EN | BACKLIGHT); lcd.write((value & ~EN) | BACKLIGHT) }
  const send = (value: number, mode: number) => { nibble((value & 0xf0) | mode); nibble(((value << 4) & 0xf0) | mode) }
  const command = (value: number) => send(value, 0)
  return {
    init() {
      lcd.write(BACKLIGHT)
      nibble(0x30); nibble(0x30); nibble(0x30); nibble(0x20)
      command(0x28); command(0x0c); command(0x01); command(0x06); command(0x02)
    },
    command,
    print(text: string) { for (const char of text) send(char.charCodeAt(0), RS) },
    setCursor(column: number, row: number) { command(0x80 | (column + (row ? 0x40 : 0))) },
    createChar(location: number, rows: number[]) { command(0x40 | (location << 3)); for (const row of rows) send(row, RS) },
    write(code: number) { send(code, RS) },
  }
}

test('the LCD shows what LiquidCrystal_I2C prints, on the right line', () => {
  const lcd = new Lcd1602(), driver = lcdDriver(lcd)
  driver.init()
  driver.print('Hello, world!')
  driver.setCursor(3, 1)
  driver.print('T=21')
  driver.write(0xdf)
  driver.print('C')
  const state = lcd.state()
  assert.equal(state.on, true)
  assert.equal(state.backlight, true)
  assert.deepEqual(state.lines, ['Hello, world!   ', '   T=21°C       '])
  assert.equal(state.cursor, null, 'cursor hidden after 0x0C')
})

test('the LCD clears, scrolls and shows custom characters', () => {
  const lcd = new Lcd1602(), driver = lcdDriver(lcd)
  driver.init()
  driver.print('ABCDEFGHIJKLMNOPQR')
  driver.command(0x18) // scrollDisplayLeft
  assert.equal(lcd.state().lines[0], 'BCDEFGHIJKLMNOPQ')
  driver.command(0x1c) // scrollDisplayRight
  driver.command(0x01)
  assert.deepEqual(lcd.state().lines, [' '.repeat(16), ' '.repeat(16)])
  driver.createChar(0, [0, 10, 31, 31, 14, 4, 0, 0])
  driver.setCursor(0, 0)
  driver.write(0)
  assert.equal(lcd.state().codes[0][0], 0)
  assert.equal(lcd.state().lines[0][0], '▒')
  driver.command(0x0e) // cursor on
  assert.deepEqual(lcd.state().cursor, { row: 0, column: 1 })
  driver.command(0x08)
  assert.equal(lcd.state().on, false)
})

// Adafruit_SSD1306's begin() for a 128x64 panel, then display() after drawing two pixels.
function adafruitBegin(oled: Ssd1306, height: 64 | 32 = 64) {
  const commands = [0xae, 0xd5, 0x80, 0xa8, height - 1, 0xd3, 0x00, 0x40, 0x8d, 0x14, 0x20, 0x00, 0xa1, 0xc8, 0xda, height === 64 ? 0x12 : 0x02, 0x81, 0xcf, 0xd9, 0xf1, 0xdb, 0x40, 0xa4, 0xa6, 0x2e, 0xaf]
  oled.begin(); oled.write(0x00); for (const c of commands) oled.write(c); oled.end()
}
function adafruitDisplay(oled: Ssd1306, buffer: Uint8Array) {
  oled.begin(); oled.write(0x00); for (const c of [0x22, 0x00, 0xff, 0x21, 0x00, 127]) oled.write(c); oled.end()
  for (let i = 0; i < buffer.length; i += 31) { oled.begin(); oled.write(0x40); for (const b of buffer.subarray(i, i + 31)) oled.write(b); oled.end() }
}
const lit = (state: ReturnType<Ssd1306['state']>, x: number, y: number) => (state.pixels[y * 16 + (x >> 3)] & (0x80 >> (x & 7))) !== 0

test('the OLED shows the pixels Adafruit_SSD1306 draws, top left at the top left', () => {
  const oled = new Ssd1306()
  adafruitBegin(oled)
  const buffer = new Uint8Array(1024)
  buffer[0] |= 1 // (0, 0)
  buffer[7 * 128 + 127] |= 0x80 // (127, 63)
  buffer[2 * 128 + 10] |= 1 << 3 // (10, 19)
  adafruitDisplay(oled, buffer)
  const state = oled.state()
  assert.equal(state.on, true)
  assert.equal(state.height, 64)
  assert.ok(lit(state, 0, 0) && lit(state, 127, 63) && lit(state, 10, 19))
  assert.equal(state.pixels.reduce((n, b) => n + b.toString(2).split('1').length - 1, 0), 3)
  const text = oledText(state)
  assert.equal(text.length, 32)
  assert.equal(text[0], '▀')
  assert.equal(text[31].length, 128)

  oled.begin(); oled.write(0x80); oled.write(0xa7); oled.end() // invertDisplay(true), one command with Co = 1
  assert.equal(oled.state().inverted, true)
  assert.equal(lit(oled.state(), 0, 0), false)
  assert.equal(lit(oled.state(), 1, 0), true)
})

test('the OLED handles 128x32 panels, page addressing and a mirrored setup', () => {
  const small = new Ssd1306(0x3c, 32)
  adafruitBegin(small, 32)
  const buffer = new Uint8Array(512); buffer[3 * 128 + 5] = 0x80
  adafruitDisplay(small, buffer)
  assert.equal(small.state().height, 32)
  assert.ok(lit(small.state(), 5, 31))

  // U8g2 style: page mode, set page 1 and column 0x12 with 0xB1, 0x12, 0x01, then data.
  const paged = new Ssd1306()
  adafruitBegin(paged)
  paged.begin(); paged.write(0x00); for (const c of [0x20, 0x02, 0xb1, 0x11, 0x02]) paged.write(c); paged.end()
  paged.begin(); paged.write(0x40); paged.write(0x01); paged.end()
  assert.ok(lit(paged.state(), 0x12, 8))

  // Segment remap off (0xA0) mirrors left to right.
  paged.begin(); paged.write(0x00); paged.write(0xa0); paged.end()
  assert.ok(lit(paged.state(), 127 - 0x12, 8))
})

/**
 * A tiny ATmega328P program: START, address, one data byte, STOP, then D13 high. Each step waits for TWINT.
 * Without a data byte it stops after the address, as the Wire library does when the address is not acknowledged.
 */
test('firmware drives a device through the TWI registers, and an absent device does not hang it', () => {
  const received: number[] = []
  const recorder: I2CDevice = { address: 0x27, begin() {}, end() {}, read: () => 0, write(byte) { received.push(byte); return true } }
  const engine = new UnoEngine(twiProgram(0x27, [0x08]), [recorder as never])
  engine.advance(20_000)
  assert.deepEqual(received, [0x08])
  assert.ok(engine.drain().some(e => e.pin === 'D13' && e.value === 1), 'the program ran past the transfer')
  assert.equal(engine.cpu.data[18] & 0xf8, 0x28, 'data byte acknowledged')

  const lonely = new UnoEngine(twiProgram(0x3c))
  lonely.advance(20_000)
  assert.equal(lonely.cpu.data[18] & 0xf8, 0x20, 'address not acknowledged')
  assert.ok(lonely.drain().some(e => e.pin === 'D13' && e.value === 1), 'a NACK ends the transfer instead of hanging')
  assert.deepEqual([...lonely.i2c.unanswered], [0x3c])
})

test('an LCD on the bus shows a byte sent by firmware', () => {
  const lcd = new Lcd1602()
  const engine = new UnoEngine(twiProgram(0x27, [0x08]), [lcd])
  engine.advance(20_000)
  assert.equal(engine.displays()[0].kind, 'lcd')
  assert.equal((engine.displays()[0] as ReturnType<Lcd1602['state']>).backlight, true)
})


test('an OLED is drawn as runs of lit pixels and summarised for reports', () => {
  const oled = createDisplay({ kind: 'oled', address: 0x3d, height: 32 }) as Ssd1306
  assert.equal(displaySummary(oled.state()), '128x32 OLED at 0x3d, display off')
  assert.deepEqual(displayLines(oled.state()), [], 'an OLED that is off shows nothing')
  // Display on, then, in page mode, three columns of page 0 fully lit: an 3x8 block.
  oled.begin(); [0x80, 0xaf, 0x40, 0xff, 0xff, 0xff].forEach(b => oled.write(b)); oled.end()
  const state = oled.state()
  assert.equal(litPixels(state), 24)
  const runs = oledPath(state).match(/M/g) ?? []
  assert.equal(runs.length, 8, 'one run per lit row')
  assert.match(oledPath(state), /h3v1h-3z/)
  assert.equal(displayLines(state).length, 16)
  const lcd = createDisplay({ kind: 'lcd', address: 0x3f, height: 64 })
  assert.ok(lcd instanceof Lcd1602)
  assert.equal(displaySummary(lcd.state()), '16x2 LCD at 0x3f, display off, backlight off')
})
