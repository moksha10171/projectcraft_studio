import assert from 'node:assert/strict'
import test from 'node:test'
import { PART_FAMILIES } from '../lib/parts'
import { getPartDetail, partSlugs } from '../lib/part-detail'
import { PART_INFO } from '../features/circuit/parts'
import { partPorts } from '../features/circuit/graph'
import studioParts from '../../data/resources/studio-parts.json'
import catalog from '../../data/projects/projects.json'

const UNO_PINS = new Set([...Array.from({ length: 14 }, (_, i) => `D${i}`), ...Array.from({ length: 6 }, (_, i) => `A${i}`), '5V', '3V3', 'GND'])

test('every part page has its name, type, code and only working links', () => {
  for (const family of PART_FAMILIES) {
    for (const { slug } of partSlugs(family.id)) {
      const part = getPartDetail(family.id, slug)
      assert.ok(part, `${family.id}/${slug} has no page`)
      assert.ok(part.name.trim() && part.type.trim() && part.shortDesc.trim(), `${family.id}/${slug} needs a name, a type and a summary`)
      assert.ok(part.code, `${family.id}/${slug} has no code`)
      assert.match(part.code.fileName, /^[a-z0-9-]+\.(ino|py|sh|txt)$/)
      assert.ok(part.keySpecs.length <= 4 && part.keySpecs.length + part.moreSpecs.length > 0, `${family.id}/${slug} has no specifications`)
      for (const link of part.links) assert.match(link.url, /^https:\/\//)
    }
  }
})

test('every related part named in the data has a page', () => {
  for (const family of PART_FAMILIES) {
    for (const raw of family.parts as { slug: string; relatedComponents?: string[] }[]) {
      const part = getPartDetail(family.id, raw.slug)
      assert.equal(part?.related.length, raw.relatedComponents?.length ?? 0, `${family.id}/${raw.slug} names a related part with no page`)
    }
  }
})

test('a wiring line joins its pin row, and unmatched lines stay listed', () => {
  const lcd = getPartDetail('arduino', 'lcd-16x2')
  assert.deepEqual(lcd?.pins.find((p) => p.pin === 'SDA'), { pin: 'SDA', role: 'I2C data line', connect: 'Arduino A4 (Uno) or Pin 20 (Mega)' })
  assert.equal(lcd?.wiring.length, 0)
})

test('Run in Studio wires real Studio parts to real Uno pins, for parts that exist', () => {
  const examples = new Set((catalog as { slug: string }[]).map((p) => p.slug))
  const entries = Object.entries(studioParts.parts)
  assert.ok(entries.length >= 10)
  for (const [key, entry] of entries) {
    const [family, slug] = key.split('/') as [Parameters<typeof getPartDetail>[0], string]
    const part = getPartDetail(family, slug)
    assert.ok(part?.studio, `${key} is not a part`)
    assert.equal(part.code?.language, 'cpp', `${key} must have Arduino code to run`)
    const ids = new Map(entry.parts.map((p) => [p.id, p.kind as keyof typeof partPorts]))
    for (const p of entry.parts) assert.ok(PART_INFO[p.kind as keyof typeof PART_INFO], `${key}: Studio has no ${p.kind}`)
    for (const net of entry.nets) {
      for (const terminal of net.terminals) {
        const [owner, port] = terminal.split(':')
        if (owner === 'board') assert.ok(UNO_PINS.has(port), `${key}: the Uno has no ${port}`)
        else assert.ok((partPorts[ids.get(owner)!] as readonly string[] | undefined)?.includes(port), `${key}: ${terminal} is not a pin`)
      }
    }
    for (const lib of entry.libraries) assert.match(`${lib.name}@${lib.version}`, /^[A-Za-z0-9 _.-]+@\d+\.\d+\.\d+$/)
    if (entry.example) assert.ok(examples.has(entry.example), `${key}: no example ${entry.example}`)
  }
})
