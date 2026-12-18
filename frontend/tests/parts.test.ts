import assert from 'node:assert/strict'
import test from 'node:test'
import { PART_FAMILIES, partSummaries } from '../lib/parts'

test('parts library lists every part once, with a family and a type', () => {
  const all = partSummaries()
  assert.equal(all.length, PART_FAMILIES.reduce((n, f) => n + f.parts.length, 0))
  const keys = new Set(all.map((p) => `${p.family}/${p.slug}`))
  assert.equal(keys.size, all.length)
  for (const p of all) {
    assert.ok(p.name.trim() && p.type.trim(), `${p.family}/${p.slug} needs a name and a type`)
  }
})

test('a family filter keeps only that family', () => {
  for (const f of PART_FAMILIES) {
    const parts = partSummaries(f.id)
    assert.equal(parts.length, f.parts.length)
    assert.ok(parts.every((p) => p.family === f.id))
  }
  assert.ok(partSummaries('esp32').every((p) => !p.has3D))
})
