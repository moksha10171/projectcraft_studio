/**
 * Turns the bytes a sketch sends over Serial into text, one byte at a time, as UTF-8: the encoding the Arduino IDE's
 * Serial Monitor reads, and the one a sketch's string literals are saved in. A character sent as several bytes (°, é,
 * an emoji) comes out whole with its last byte; until then that byte gives an empty string. A byte that cannot start
 * or continue a character becomes U+FFFD (�), as the IDE shows it.
 */
export function uartText(): (byte: number) => string {
  const decoder = new TextDecoder('utf-8')
  return byte => decoder.decode(Uint8Array.of(byte), { stream: true })
}
