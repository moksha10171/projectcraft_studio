/** Keyboard and search rules for the Studio's custom Select, kept apart from React so they can be tested. */

export interface SelectOption<V extends string = string> {
  value: V
  label: string
  /** Options with the same group are shown under one heading, in the order they first appear. */
  group?: string
  disabled?: boolean
}

/** Options whose label contains every word of the query, ignoring case and extra spaces. */
export function filterOptions<V extends string>(options: SelectOption<V>[], query: string): SelectOption<V>[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return options
  return options.filter(option => {
    const text = `${option.label} ${option.group ?? ''}`.toLowerCase()
    return words.every(word => text.includes(word))
  })
}

/** The index the highlight moves to for a key, skipping disabled options. -1 when nothing can be highlighted. */
export function moveHighlight(options: SelectOption[], current: number, key: string, pageSize = 8): number {
  const enabled = options.map((option, index) => option.disabled ? -1 : index).filter(index => index >= 0)
  if (!enabled.length) return -1
  const first = enabled[0], last = enabled[enabled.length - 1]
  if (key === 'Home') return first
  if (key === 'End') return last
  const position = enabled.indexOf(current)
  if (position < 0) return key === 'ArrowUp' || key === 'PageUp' ? last : first
  const step = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : key === 'PageDown' ? pageSize : key === 'PageUp' ? -pageSize : 0
  return enabled[Math.min(enabled.length - 1, Math.max(0, position + step))]
}

/** Type-ahead: the first enabled option after the current one whose label starts with the typed text, wrapping round. */
export function typeAhead(options: SelectOption[], current: number, typed: string): number {
  const text = typed.toLowerCase()
  if (!text) return current
  // Pressing the same letter again moves on to the next match; a longer string stays on a match that still fits.
  const repeat = text.length > 1 && [...text].every(char => char === text[0])
  const needle = repeat ? text[0] : text
  const start = repeat || text.length === 1 ? current + 1 : current
  for (let i = 0; i < options.length; i++) {
    const index = (Math.max(0, start) + i) % options.length
    const option = options[index]
    if (!option.disabled && option.label.toLowerCase().startsWith(needle)) return index
  }
  return current
}

/** Options split into their groups, in order. Ungrouped options come first under an empty heading. */
export function groupOptions<V extends string>(options: SelectOption<V>[]): { group: string; items: { option: SelectOption<V>; index: number }[] }[] {
  const groups: { group: string; items: { option: SelectOption<V>; index: number }[] }[] = []
  options.forEach((option, index) => {
    const name = option.group ?? ''
    let bucket = groups.find(entry => entry.group === name)
    if (!bucket) { bucket = { group: name, items: [] }; groups.push(bucket) }
    bucket.items.push({ option, index })
  })
  return groups
}

/** Options reordered so each group's options sit together, keeping first-appearance order. */
export function orderByGroup<V extends string>(options: SelectOption<V>[]): SelectOption<V>[] {
  return groupOptions(options).flatMap(entry => entry.items.map(item => item.option))
}
