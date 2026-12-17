// Studio's dropdowns are its own Select (a button that opens a listbox), not native <select>,
// so Playwright's selectOption and inputValue do not apply. These helpers drive it as a person would.

/** Open the Select behind `trigger` and pick an option by its value, or by its visible label with `{ label }`. */
export async function pick(trigger, choice) {
  await trigger.click()
  const popup = trigger.page().locator('.select-popup')
  const option = typeof choice === 'string'
    ? popup.locator(`[role=option][data-value="${choice.replace(/["\\]/g, '\\$&')}"]`)
    : popup.getByRole('option', { name: choice.label, exact: true })
  await option.click()
  await popup.waitFor({ state: 'detached' })
}

/** The value a Select shows now ('' when nothing is chosen). */
export async function valueOf(trigger) {
  return (await trigger.getAttribute('data-value')) ?? ''
}
