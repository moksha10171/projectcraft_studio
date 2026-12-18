import assert from 'node:assert/strict'
import { browserName, launchBrowser } from './launch-browser.mjs'
import { pick, valueOf } from './select-option.mjs'

// UI quality checks over the website and Studio. Use a disposable instance: they create projects.
// Covers input spacing and validation, Title Case labels, cursors, corner radius, minimum text size,
// horizontal overflow at common widths, and keyboard behaviour.
const origin = process.env.STUDIO_ORIGIN || 'http://localhost:3000'
// PLAYWRIGHT_BROWSER picks chromium (default), firefox or webkit; see launch-browser.mjs.
const browser = await launchBrowser()
const WIDTHS = [1440, 1024, 768, 390, 320]
const PAGES = ['/', '/docs', '/projects', '/projects/arduino-led-blink', '/search', '/resources', '/resources/arduino', '/resources/arduino/arduino-uno-r4-wifi', '/resources/arduino/lcd-16x2', '/resources/esp32/esp32-devkit-v1', '/resources/raspberry-pi/raspberry-pi-4', '/resources/components/carbon-film-resistor', '/resources/esp32', '/resources/raspberry-pi', '/resources/components', '/privacy', '/terms', '/cookies']
// Pages whose headings are the app's own wording (other pages show catalog and hardware names).
const TITLED_PAGES = new Set(['/', '/resources/arduino/lcd-16x2', '/resources/esp32/esp32-devkit-v1', '/resources/raspberry-pi/raspberry-pi-4', '/docs', '/resources', '/privacy', '/terms', '/cookies', '/search'])
const failures = []
const fail = (where, problem) => failures.push(`${where}: ${problem}`)

/** Runs in the page: collect violations of the visual rules. */
function inspect({ checkTitles }) {
  const out = []
  const skip = el => !!el.closest('.monaco-editor, nextjs-portal, .sr-only')
  const visible = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' }
  const name = el => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`
  const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth
  if (overflow > 1) out.push(`page scrolls sideways by ${overflow}px`)
  for (const el of document.querySelectorAll('button, a[href], [role=tab], summary, select, input[type=checkbox], input[type=radio], input[type=range]')) {
    if (skip(el) || !visible(el) || el.closest('.template-card')) continue
    const cursor = getComputedStyle(el).cursor, disabled = el.disabled || el.getAttribute('aria-disabled') === 'true'
    if (disabled ? !['not-allowed', 'default'].includes(cursor) : !['pointer', 'grab'].includes(cursor)) out.push(`cursor ${cursor} on ${disabled ? 'disabled ' : ''}${name(el)}`)
  }
  // Controls use an 8px radius (tab strips are square, chips are pills); cards use 12px.
  for (const el of document.querySelectorAll('button, [data-slot=button], .workbench input:not([type=range]):not([type=checkbox]):not([type=radio]), .workbench select')) {
    if (skip(el) || !visible(el)) continue
    const style = getComputedStyle(el), radius = parseFloat(style.borderTopLeftRadius)
    const painted = style.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(style.borderTopWidth) > 0
    if (painted && !(radius === 0 || radius === 4 || radius === 8 || radius > 100)) out.push(`corner radius ${radius}px on ${name(el)}`)
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement
    if (!el || !node.textContent.trim() || skip(el) || el.closest('svg') || !visible(el)) continue
    const size = parseFloat(getComputedStyle(el).fontSize)
    if (size < 11) out.push(`${size}px text in ${name(el)}`)
  }
  const minor = new Set(['a', 'an', 'the', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'for', 'with', 'vs', 'by', 'at', 'from', 'as', 'via', 'is'])
  const titled = text => text.split(/\s+/).every((word, index) => {
    const bare = word.replace(/^[^A-Za-z]+|[^A-Za-z0-9]+$/g, '')
    if (!bare || /[a-z][A-Z]|\d|\.[a-z]+$|_/.test(bare) || !/^[a-z]/.test(bare)) return true
    return index > 0 && minor.has(bare)
  })
  const selectors = ['button:not(.file-item):not(.link-button)', '[data-slot=button]', '[role=tab]', 'summary', '.field > span:first-child', '.rail-heading', 'th', 'legend', '.template-card strong']
  if (checkTitles) selectors.push('h1', 'h2', 'h3', 'nav a')
  else selectors.push('.workbench h1', '.workbench h2', '.workbench h3')
  for (const el of document.querySelectorAll(selectors.join(','))) {
    // Connection rows, saved runs, accordion questions and the value a Select shows (a project or model name) are content, not labels.
    if (skip(el) || !visible(el) || (el.matches('.select-trigger') && el.getAttribute('data-value')) || el.closest('.wire-list, .pin-list, .tray-grid, .run-list, .assistant-starters, .assistant-message, [data-slot=accordion-trigger], h3[data-orientation], .md, .tool-activity') || el.querySelector('p, code')) continue
    const clone = el.cloneNode(true)
    clone.querySelectorAll('.count, .sr-only, small, svg, .plot-latest').forEach(node => node.remove())
    const text = clone.textContent.replace(/\s+/g, ' ').trim()
    if (!text || text.length > 60 || /[.?!…:]$/.test(text) || /^(board:|[A-Z]?\d)/.test(text) || /\.(ino|py|h|cpp)\b/.test(text)) continue
    if (!titled(text)) out.push(`label is not Title Case: "${text}"`)
  }
  return [...new Set(out)]
}

async function check(page, where, options = { checkTitles: true }) {
  await page.waitForTimeout(150)
  for (const problem of await page.evaluate(inspect, options)) fail(where, problem)
}

try {
  // ---- layout, cursors, radius, text size and labels, at every width -----------------------------
  for (const width of WIDTHS) {
    const context = await browser.newContext({ viewport: { width, height: 860 }, reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.setDefaultTimeout(60_000)
    page.on('pageerror', error => fail(`${width}`, `page error: ${error.message}`))
    for (const path of PAGES) {
      await page.goto(origin + path, { waitUntil: 'networkidle' })
      await check(page, `${width} ${path}`, { checkTitles: TITLED_PAGES.has(path) })
    }
    const project = await (await page.request.post(origin + '/api/workbench/projects', { data: { name: `UI check ${width}`, template: 'dimmer' } })).json()
    // Wait for Studio's first requests to finish before the reload: WebKit reports requests cut off by a reload as page errors.
    await page.goto(origin + '/studio', { waitUntil: 'networkidle' })
    await page.evaluate(id => localStorage.setItem('projectcraft:last-project', id), project.id)
    await page.reload({ waitUntil: 'networkidle' })
    await page.locator('.monaco-editor').first().waitFor()
    const narrow = width <= 800
    const surface = async label => { if (narrow) await page.getByRole('tablist', { name: 'Work Surface' }).getByRole('tab', { name: label }).click() }
    await check(page, `${width} studio code`, { checkTitles: false })
    await surface('Circuit'); await check(page, `${width} studio circuit`, { checkTitles: false })
    await surface('Results')
    for (const tab of ['Signals', 'Plotter', 'Wiring Check', 'Compare', 'Run History', 'Notes']) {
      await page.getByRole('tab', { name: tab }).click(); await check(page, `${width} studio ${tab}`, { checkTitles: false })
    }
    if (narrow) { await page.getByRole('button', { name: 'Open Workspace Navigation' }).click(); await check(page, `${width} studio navigation`, { checkTitles: false }); await page.keyboard.press('Escape') }
    // Phones reach the Assistant, Settings and the board through the More sheet.
    const more = async item => { await page.getByRole('button', { name: 'More Actions' }).click(); await page.getByRole('menuitem', { name: item }).click() }
    if (narrow) {
      await page.getByRole('button', { name: 'More Actions' }).click(); await check(page, `${width} more sheet`, { checkTitles: false })
      await page.getByRole('menuitem', { name: /^Board/ }).click(); await check(page, `${width} board sheet`, { checkTitles: false }); await page.keyboard.press('Escape')
      await more('Assistant')
    } else await page.getByRole('button', { name: 'Assistant', exact: true }).click()
    await check(page, `${width} assistant`, { checkTitles: false })
    await page.getByRole('button', { name: 'Add Context' }).click()
    await check(page, `${width} add context menu`, { checkTitles: false })
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: /^AI Model:/ }).click()
    await page.getByRole('button', { name: 'Add Provider' }).click()
    await check(page, `${width} providers`, { checkTitles: false })
    await page.getByRole('button', { name: 'Back To Assistant' }).click()
    await page.getByRole('button', { name: 'Close Assistant' }).click()
    if (narrow) await more('Studio Settings'); else await page.getByRole('button', { name: 'Studio Settings' }).click()
    await page.locator('.setup-list, .setup-error').first().waitFor()
    await check(page, `${width} settings with setup`, { checkTitles: false })
    await page.keyboard.press('Escape')
    if (narrow) await page.getByRole('button', { name: 'Open Workspace Navigation' }).click()
    await page.getByRole('button', { name: 'New Project', exact: true }).click()
    await page.getByRole('dialog').waitFor()
    await check(page, `${width} new project dialog`, { checkTitles: false })
    await context.close()
  }

  // ---- input spacing and validation ---------------------------------------------------------------
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(60_000)
  await page.goto(origin + '/search', { waitUntil: 'networkidle' })
  const search = page.getByRole('textbox', { name: 'Search projects' })
  await search.fill('')
  await search.pressSequentially('  led    blink  ')
  assert.equal(await search.inputValue(), 'led blink ', 'search: no leading or double spaces while typing')

  await page.goto(origin + '/studio', { waitUntil: 'networkidle' })
  await page.locator('dialog[open], .monaco-editor').first().waitFor()
  if (!await page.getByRole('dialog').count()) await page.getByRole('button', { name: 'New Project', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const newName = dialog.getByLabel('Project name', { exact: true })
  await newName.fill('')
  await newName.pressSequentially('   ')
  assert.equal(await newName.inputValue(), '', 'a name cannot start with a space')
  await dialog.getByRole('button', { name: 'Create Project' }).click()
  await dialog.getByRole('alert').filter({ hasText: 'Project name is required.' }).waitFor()
  await newName.pressSequentially('Spacing   test  ')
  assert.equal(await newName.inputValue(), 'Spacing test ')
  // Explicit, because the default board depends on whether this machine has the Arduino compiler.
  await pick(dialog.getByLabel('Target board'), 'uno')
  const created = page.waitForResponse(r => r.url().endsWith('/api/workbench/projects') && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: 'Create Project' }).click()
  const project = await (await created).json()
  assert.equal(project.name, 'Spacing test', 'trimmed on submit')
  await page.locator('.monaco-editor').first().waitFor()
  const saved = async () => (await (await page.request.get(`${origin}/api/workbench/projects/${project.id}`)).json())

  // A newcomer can press Create straight away: the suggested name follows the starting point.
  const fresh = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  await fresh.route('**/api/compile/info', route => route.fulfill({ json: { arduinoCli: false } }))
  await fresh.goto(origin + '/studio', { waitUntil: 'networkidle' })
  await fresh.locator('dialog[open], .monaco-editor').first().waitFor()
  if (!await fresh.getByRole('dialog').count()) await fresh.getByRole('button', { name: 'New Project', exact: true }).click()
  const starter = fresh.getByRole('dialog')
  await starter.locator('.template-card', { hasText: 'Servo Control' }).click()
  assert.match(await starter.getByLabel('Project name', { exact: true }).inputValue(), /^Servo Control( \d+)?$/, 'default name follows the template')
  // Without a compiler, a board that can run here is chosen; picking an Arduino explains and offers a way back.
  await fresh.waitForFunction(() => [...document.querySelectorAll('dialog [role=combobox]')].some(el => /^target board$/i.test(el.getAttribute('aria-label') || '') && el.getAttribute('data-value') === 'pi4'))
  assert.equal(await starter.getByRole('note').count(), 0, 'Raspberry Pi needs no Arduino compiler')
  await pick(starter.getByLabel('Target board'), 'uno')
  await starter.getByRole('note').filter({ hasText: 'Arduino compiler not found' }).waitFor()
  assert.equal(await starter.evaluate(el => el.scrollHeight - el.clientHeight), 0, 'the dialog fits a 1366 x 768 laptop without scrolling')
  await starter.getByRole('button', { name: 'Use Raspberry Pi Instead' }).click()
  assert.equal(await valueOf(starter.getByLabel('Target board')), 'pi4')
  assert.equal(await starter.getByRole('note').count(), 0, 'Raspberry Pi needs no Arduino compiler')
  await fresh.close()

  // Without a compiler, an Arduino project offers Check Setup, which shows each gap with its command; after an
  // install, Check Again clears the notice.
  const setupPage = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  await setupPage.route('**/api/compile/info', route => route.fulfill({ json: { arduinoCli: false } }))
  let installed = false
  await setupPage.route('**/api/workbench/setup', route => route.fulfill({ json: installed
    ? { arduinoReady: true, items: [{ id: 'arduino-cli', title: 'Arduino Compiler', status: 'ready', detail: 'Arduino CLI 1.5.1.' }, { id: 'avr-core', title: 'Arduino AVR Core', status: 'ready', detail: 'arduino:avr 1.8.8.' }] }
    : { arduinoReady: false, items: [{ id: 'arduino-cli', title: 'Arduino Compiler', status: 'ready', detail: 'Arduino CLI 1.5.1.' }, { id: 'avr-core', title: 'Arduino AVR Core', status: 'mismatch', detail: 'arduino:avr 1.8.6 is installed, but projects pin 1.8.8, so builds are refused.', fix: { summary: 'Install version 1.8.8 alongside it.', command: 'arduino-cli core install arduino:avr@1.8.8' } }] } }))
  await setupPage.goto(origin + '/studio', { waitUntil: 'domcontentloaded' })
  await setupPage.evaluate(id => localStorage.setItem('projectcraft:last-project', id), project.id)
  await setupPage.reload({ waitUntil: 'networkidle' })
  await setupPage.locator('.monaco-editor').first().waitFor()
  await setupPage.getByRole('note').filter({ hasText: 'Arduino compiler not found' }).getByRole('button', { name: 'Check Setup' }).click()
  const settingsDialog = setupPage.getByRole('dialog', { name: 'Studio Settings' })
  await settingsDialog.locator('.setup-item.is-mismatch').filter({ hasText: 'Wrong Version' }).waitFor()
  await settingsDialog.getByRole('button', { name: 'Copy Command: arduino-cli core install arduino:avr@1.8.8' }).waitFor()
  await check(setupPage, 'settings with a setup gap', { checkTitles: false })
  installed = true
  await settingsDialog.getByRole('button', { name: 'Check Again' }).click()
  await settingsDialog.locator('.setup-item.is-mismatch').waitFor({ state: 'detached' })
  await setupPage.keyboard.press('Escape')
  assert.equal(await setupPage.getByRole('note').filter({ hasText: 'Arduino compiler not found' }).count(), 0, 'a ready compiler clears the notice')
  await setupPage.close()

  // An I2C display added from the palette draws its screen and says how to wire it until it is on the bus.
  const displayProject = await (await page.request.post(origin + '/api/workbench/projects', { data: { name: 'UI check display', template: 'empty' } })).json()
  const displayPage = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  await displayPage.goto(origin + '/studio', { waitUntil: 'domcontentloaded' })
  await displayPage.evaluate(id => localStorage.setItem('projectcraft:last-project', id), displayProject.id)
  await displayPage.reload({ waitUntil: 'networkidle' })
  const addPart = async name => {
    await displayPage.getByRole('button', { name: 'Add a Part', exact: true }).click()
    await displayPage.getByRole('dialog', { name: 'Add a Part' }).getByRole('button', { name }).click()
  }
  await addPart('LCD')
  await addPart('OLED')
  await displayPage.locator('.display-glass.lcd').waitFor()
  await displayPage.locator('.display-glass.oled').waitFor()
  // A new part opens its side panel, which says how to wire an unwired display.
  await displayPage.locator('.circuit-drawer .sim-status.warn').filter({ hasText: 'Connect SDA to A4, SCL to A5, VCC to 5V, GND to GND' }).waitFor()
  await check(displayPage, 'circuit with displays', { checkTitles: false })
  await displayPage.close()
  await page.request.delete(`${origin}/api/workbench/projects/${displayProject.id}`)

  const title = page.getByRole('textbox', { name: 'Project name' })
  await title.fill('')
  await page.getByRole('alert').filter({ hasText: 'Project name is required.' }).waitFor()
  await title.blur()
  assert.equal(await title.inputValue(), 'Spacing test', 'an empty name is never saved')
  await title.fill('')
  await title.pressSequentially('  Renamed    by  keyboard ')
  assert.equal(await title.inputValue(), 'Renamed by keyboard ')
  await title.press('Enter')
  assert.equal(await title.inputValue(), 'Renamed by keyboard')
  await page.waitForFunction(() => [...document.querySelectorAll('.save-status')].some(el => el.textContent.trim() === 'Saved'))
  assert.equal((await saved()).name, 'Renamed by keyboard')

  await page.getByRole('button', { name: 'Add or Manage Files' }).click()
  const fileName = page.getByRole('textbox', { name: 'New file name' })
  const addFile = page.getByRole('button', { name: 'Add File' })
  for (const [typed, message] of [['sketch.ino', /already exists/], ['notes', /file extension/], ['.env', /dot/]]) {
    await fileName.fill(typed); await addFile.click()
    await page.getByRole('alert').filter({ hasText: message }).waitFor()
  }
  await fileName.fill('')
  await fileName.pressSequentially('my helper.h')
  assert.equal(await fileName.inputValue(), 'myhelper.h', 'file names cannot contain spaces')
  await addFile.click()
  await page.getByRole('button', { name: 'myhelper.h', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Add or Manage Files' }).click()
  await page.getByRole('button', { name: 'Delete File myhelper.h' }).click()
  await page.getByRole('button', { name: 'myhelper.h', exact: true }).waitFor() // One press only arms the button.
  await page.getByRole('button', { name: 'Confirm Delete myhelper.h' }).click()
  await page.getByRole('button', { name: 'myhelper.h', exact: true }).waitFor({ state: 'detached' })

  // ---- keyboard -----------------------------------------------------------------------------------
  await page.getByRole('tab', { name: 'Problems' }).click()
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.getByRole('tab', { name: 'Build Output' }).getAttribute('aria-selected'), 'true')
  await page.keyboard.press('End')
  assert.equal(await page.getByRole('tab', { name: 'Notes' }).getAttribute('aria-selected'), 'true')
  await page.keyboard.press('Home')
  await page.keyboard.press('Tab')
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'result-view', 'Tab leaves the tab list for the panel')
  await page.keyboard.press('Shift+Tab')
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'result-tab-problems', 'Shift+Tab returns to the selected tab')
  const separator = page.getByRole('separator', { name: 'Resize results panel' })
  await separator.focus()
  const before = Number(await separator.getAttribute('aria-valuenow'))
  await page.keyboard.press('ArrowUp')
  assert.equal(Number(await separator.getAttribute('aria-valuenow')), before + 24, 'the panel resizes from the keyboard')

  const opener = page.getByRole('button', { name: 'Assistant', exact: true })
  await opener.click()
  await page.waitForFunction(() => document.activeElement?.id === 'assistant-input')
  await page.keyboard.press('Escape')
  await page.locator('.assistant-drawer').waitFor({ state: 'detached' })
  assert.equal(await opener.evaluate(el => el === document.activeElement), true, 'focus returns to the button that opened the assistant')

  // Every Tab stop on a page shows where focus is, forwards and backwards.
  for (const path of ['/', '/projects', '/studio']) {
    await page.goto(origin + path, { waitUntil: 'networkidle' })
    for (const key of [...Array(14).fill('Tab'), ...Array(5).fill('Shift+Tab')]) {
      await page.keyboard.press(key)
      const problem = await page.evaluate(() => {
        const el = document.activeElement
        if (!el || el === document.body || el.closest('.monaco-editor')) return null
        const style = getComputedStyle(el), box = el.getBoundingClientRect()
        const ringed = (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none' || !!el.closest('.terminal, .circuit-part')
        if (!ringed) return `no visible focus on ${el.tagName} ${el.textContent?.trim().slice(0, 30)}`
        if (box.width === 0 || box.height === 0) return `focus on a hidden ${el.tagName}`
        return null
      })
      if (problem) fail(`keyboard ${path}`, problem)
    }
  }

  // AI provider fields reject spaces and explain bad numbers and URLs.
  await page.goto(origin + '/studio', { waitUntil: 'networkidle' })
  await page.locator('.monaco-editor').first().waitFor()
  await page.evaluate(() => localStorage.removeItem('studio-model-sections'))
  await page.reload({ waitUntil: 'networkidle' })
  // A slow build shows that it is still working, and for how long.
  await page.route('**/api/workbench/projects/*/build', async route => { await new Promise(resolve => setTimeout(resolve, 3000)); await route.fulfill({ status: 503, json: { detail: 'Slow build stand-in' } }) })
  await page.getByRole('button', { name: 'Build', exact: true }).click()
  await page.getByRole('progressbar', { name: 'Build in progress' }).waitFor()
  await page.getByText(/(Compiling|Checking)… [1-9] s/).waitFor()
  await page.getByText('Slow build stand-in').waitFor()
  assert.equal(await page.getByRole('progressbar').count(), 0)
  await page.getByRole('button', { name: 'Dismiss Message' }).click()

  await page.getByRole('button', { name: 'Assistant', exact: true }).click()
  await page.getByRole('button', { name: /^AI Model:/ }).click()
  await pick(page.getByRole('combobox', { name: 'New Provider' }), 'custom')
  await page.getByRole('button', { name: 'Add Provider' }).click()
  const key = page.getByLabel('API Key', { exact: true })
  await key.fill('  sk-test 123  ')
  assert.equal(await key.inputValue(), 'sk-test123')
  await page.getByLabel('Base URL').fill('localhost:11434')
  await page.getByText('The base URL must start with http:// or https://.').or(page.getByText(/Enter a full URL/)).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Test Connection' }).isDisabled(), true)
  await page.getByLabel('Base URL').fill('http://localhost:11434/v1')
  await page.getByLabel('Max Tokens').fill('12')
  await page.getByText('Max tokens must be between 512 and 32768.').waitFor()
  await page.getByLabel('Max Tokens').fill('4096')
  assert.equal(await page.getByRole('button', { name: 'Test Connection' }).isDisabled(), false)
  // Model names come from the provider, so nobody has to guess them.
  await page.route('**/api/agent/models', route => route.fulfill({ json: { models: ['qwen-test:7b', 'llama-test:8b'] } }))
  await page.getByRole('button', { name: 'Load Models' }).click()
  await page.getByText('2 models available to this account.').waitFor()
  await pick(page.getByRole('combobox', { name: 'Available Models' }), 'llama-test:8b')
  assert.equal(await page.getByLabel('Model ID', { exact: true }).inputValue(), 'llama-test:8b')
  await context.close()
} finally {
  await browser.close()
}
assert.deepEqual(failures, [])
console.log(`[${browserName}] UI check passed: ${PAGES.length} pages and Studio at ${WIDTHS.join(', ')} px, input rules and keyboard behaviour.`)
