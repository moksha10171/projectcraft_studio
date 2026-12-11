/**
 * Hand-assembled Uno firmware for tests: one I2C write through the TWI registers, the way the Wire library does it,
 * then D13 high. r18 keeps the TWI status from just before STOP. With no data the transfer ends after the address.
 */
export function twiProgram(address: number, data: number[] = []): string {
  const words: number[] = []
  const ldi = (d: number, k: number) => words.push(0xe000 | ((k & 0xf0) << 4) | ((d - 16) << 4) | (k & 0x0f))
  const sts = (addr: number, r: number) => words.push(0x9200 | (r << 4), addr)
  const lds = (r: number, addr: number) => words.push(0x9000 | (r << 4), addr)
  const wait = () => { lds(17, 0xbc); words.push(0xfe00 | (17 << 4) | 7); words.push(0xcffc) } // LDS r17,TWCR; SBRS r17,7; RJMP back
  ldi(16, 0xa4); sts(0xbc, 16); wait()                   // TWINT | TWSTA | TWEN
  ldi(16, address << 1); sts(0xbb, 16); ldi(16, 0x84); sts(0xbc, 16); wait()
  for (const byte of data) { ldi(16, byte); sts(0xbb, 16); ldi(16, 0x84); sts(0xbc, 16); wait() }
  lds(18, 0xb9)                                          // TWSR before STOP, for the test to read
  ldi(16, 0x94); sts(0xbc, 16)                           // TWINT | TWSTO | TWEN
  words.push(0x9a25, 0x9a2d, 0xcfff)                     // SBI DDRB,5; SBI PORTB,5; RJMP .
  const bytes = words.flatMap(w => [w & 0xff, w >> 8])
  const lines: string[] = []
  for (let i = 0; i < bytes.length; i += 16) {
    const chunk = bytes.slice(i, i + 16), record = [chunk.length, (i >> 8) & 0xff, i & 0xff, 0, ...chunk]
    record.push((-record.reduce((a, b) => a + b, 0)) & 0xff)
    lines.push(':' + record.map(b => b.toString(16).padStart(2, '0')).join(''))
  }
  return [...lines, ':00000001FF'].join('\n')
}
