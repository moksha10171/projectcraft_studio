import assert from 'node:assert/strict'
import http from 'node:http'
import { browserName, launchBrowser } from './launch-browser.mjs'
import { pick, valueOf } from './select-option.mjs'

// Use a disposable instance. These checks create projects and run local tools.
const origin = process.env.STUDIO_ORIGIN || 'http://localhost:3000'

/** Export is a menu of formats; the bundle is the ProjectCraft one. */
async function exportBundle(page) {
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('menuitem', { name: /ProjectCraft Bundle/ }).click()
}
// PLAYWRIGHT_BROWSER picks chromium (default), firefox or webkit; see launch-browser.mjs.
const browser = await launchBrowser()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(60_000) // Slow or busy machines need more than Playwright's 30 s.
  // Select everything and paste the new source, both through the editor itself, so the text is not
  // auto-indented or bracket-closed as typing would be. (A synthetic paste event worked only in Chromium:
  // Firefox and WebKit ignored it.) Then check the editor holds exactly that source, so a replacement that
  // did not take fails here rather than at a later build.
  const replaceSource = async content => {
    await page.locator('.monaco-editor .view-lines').click()
    await page.evaluate(text => {
      const editor = window.monaco?.editor.getEditors().find(candidate => candidate.hasTextFocus())
      if (!editor) throw new Error('no focused code editor to paste into')
      editor.setSelection(editor.getModel().getFullModelRange())
      editor.trigger('keyboard', 'paste', { text })
      const value = editor.getValue().replaceAll('\r\n', '\n')
      if (value !== text) throw new Error(`the editor did not take the new source; it holds ${JSON.stringify(value.slice(0, 160))}`)
    }, content)
  }
  // Put the caret at the end of the file through the editor. (Ctrl+End is the editor's shortcut only where it
  // thinks it is not on a Mac; Playwright's WebKit looks like Safari on a Mac, where the shortcut is Cmd+Down.)
  const caretToEnd = async () => {
    await page.locator('.monaco-editor .view-lines').click()
    await page.evaluate(() => {
      const editor = window.monaco?.editor.getEditors().find(candidate => candidate.hasTextFocus())
      if (!editor) throw new Error('no focused code editor')
      const model = editor.getModel()
      const line = model.getLineCount()
      editor.setPosition({ lineNumber: line, column: model.getLineMaxColumn(line) })
    })
  }
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  for (const path of ['/', '/resources', '/projects', '/studio']) {
    const response = await page.goto(origin + path, { waitUntil: 'networkidle' })
    assert.equal(response.status(), 200, path)
  }
  // An empty instance opens the dialog itself once loading finishes; an instance with projects opens the editor.
  await page.locator('dialog[open], .monaco-editor').first().waitFor()
  if (!await page.getByRole('dialog').count()) await page.getByRole('button', { name: 'New Project', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Project name', { exact: true }).fill('Browser blink experiment')
  await pick(dialog.getByLabel('Target board'), 'uno')
  const created = page.waitForResponse(r => r.url().endsWith('/api/workbench/projects') && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: 'Create Project' }).click()
  const project = await (await created).json()
  await page.locator('.monaco-editor').first().waitFor({ timeout: 30_000 })
  const health = await (await page.request.get(origin + '/api/health')).json()
  assert.equal(health.status, 'healthy')

  const compiled = page.waitForResponse(r => r.url().endsWith(`/projects/${project.id}/build`), { timeout: 150_000 })
  await page.getByRole('button', { name: 'Build', exact: true }).click()
  const build = await (await compiled).json()
  const cli = await (await page.request.get(origin + '/api/compile/info')).json()
  if (cli.arduinoCli) {
    assert.equal(build.status, 'passed', build.output)
    assert.ok(build.artifact?.content.startsWith(':'))
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    await page.waitForFunction(() => /[2-9]\.\d{2} s simulated/.test(document.querySelector('.workbench-status')?.textContent || ''), undefined, { timeout: 30_000 })
    await page.getByRole('tab', { name: 'Serial' }).click()
    await page.getByText(/LED on/).last().waitFor()
    // Real Blink toggles D13 every second: the analyzer must measure a 0.5 Hz, 50 % signal.
    await page.waitForFunction(() => /[3-9]\.\d{2} s simulated/.test(document.querySelector('.workbench-status')?.textContent || ''), undefined, { timeout: 30_000 })
    await page.getByRole('tab', { name: 'Signals' }).click()
    await page.waitForFunction(() => /0\.500 Hz/.test(document.querySelector('.signal-measurements')?.textContent || ''), undefined, { timeout: 15_000 })
    assert.match(await page.locator('.signal-measurements').innerText(), /D13[\s\S]*50\.0 %/)
    const vcdDownload = page.waitForEvent('download')
    await page.getByRole('button', { name: /VCD/ }).click()
    const vcd = await vcdDownload
    assert.equal(vcd.suggestedFilename(), 'projectcraft-signals.vcd')
    const vcdText = await (await import('node:fs/promises')).readFile(await vcd.path(), 'utf8')
    assert.match(vcdText, /\$timescale 1 ns \$end/)
    assert.match(vcdText, /\$var wire 1 ! D13 \$end/)
    await page.getByRole('tab', { name: 'Wiring Check' }).click()
    await page.getByText(/No connections are defined/).waitFor()
    const captured = page.waitForResponse(r => r.url().endsWith(`/projects/${project.id}/recordings`))
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    const capture = await (await captured).json()
    assert.equal(capture.origin, 'emulator')
    assert.ok(capture.trace.some(e => e.pin === 'D13' && e.value === 1))
    assert.ok(capture.trace.some(e => e.pin === 'D13' && e.value === 0))
  } else {
    assert.equal(build.status, 'unavailable')
    assert.match(build.output, /Arduino CLI/)
    // A failure with no source location opens the output that explains it.
    assert.match(await page.locator('.build-output').innerText(), /Arduino CLI/)
  }
  const download = page.waitForEvent('download')
  await exportBundle(page)
  assert.match((await download).suggestedFilename(), /projectcraft\.json$/)
  const exported = await (await page.request.get(`${origin}/api/workbench/projects/${project.id}/export`)).json()
  const reopenedResponse = await page.request.post(origin + '/api/workbench/import', { data: exported })
  assert.equal(reopenedResponse.status(), 200)
  const reopened = await reopenedResponse.json()
  assert.deepEqual(reopened.files, project.files)
  assert.equal(reopened.boardId, 'uno')
  assert.equal(reopened.coreVersion, project.coreVersion)

  // Stale results are visible as soon as source changes.
  await caretToEnd()
  await page.keyboard.insertText('\n// edit after build\n')
  await page.getByText('Edited since the last build', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Run', exact: true }).isEnabled(), true, 'Run stays available and rebuilds')
  await exportBundle(page)

  if (cli.arduinoCli) {
    // Rebuild an edited timing value, then compare the two actual captures.
    await replaceSource(project.files[0].content.replaceAll('delay(1000)', 'delay(500)'))
    const fasterBuild = page.waitForResponse(r => r.url().endsWith(`/projects/${project.id}/build`), { timeout: 150_000 })
    await page.getByRole('button', { name: 'Build', exact: true }).click()
    assert.equal((await (await fasterBuild).json()).status, 'passed')
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    await page.waitForFunction(() => /[2-9]\.\d{2} s simulated/.test(document.querySelector('.workbench-status')?.textContent || ''), undefined, { timeout: 30_000 })
    // Export immediately after Stop must include the recording still being saved.
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    const savedDownload = page.waitForEvent('download')
    await exportBundle(page)
    await savedDownload
    const capturedBundle = await (await page.request.get(`${origin}/api/workbench/projects/${project.id}/export`)).json()
    assert.equal(capturedBundle.runs.filter(run => run.trace?.length).length, 2)
    await page.getByRole('tab', { name: 'Compare' }).click()
    await page.getByRole('columnheader', { name: 'Reference Rising Interval', exact: true }).waitFor()
    assert.match(await page.locator('.run-comparison').innerText(), /1000\.\d+ ms/)
    assert.match(await page.locator('.run-comparison').innerText(), /2000\.\d+ ms/)

    // Compiler diagnostics remain linked to the selected source file and line.
    await replaceSource('void setup() {\n  unknown_function();\n}\nvoid loop() {}\n')
    const invalidBuild = page.waitForResponse(r => r.url().endsWith(`/projects/${project.id}/build`), { timeout: 150_000 })
    await page.getByRole('button', { name: 'Build', exact: true }).click()
    const invalid = await (await invalidBuild).json()
    assert.equal(invalid.status, 'failed')
    assert.ok(invalid.diagnostics.some(d => d.file === 'sketch.ino' && d.line === 2))
    await page.getByRole('button', { name: 'Go To Line 2' }).click()
    await page.waitForFunction(() => document.activeElement?.closest('.monaco-editor') !== null)
  }

  if (cli.arduinoCli) {
    await page.getByRole('button', { name: 'New Project', exact: true }).click()
    const newDialog = page.getByRole('dialog')
    await newDialog.getByLabel('Project name', { exact: true }).fill('Browser button experiment')
    await newDialog.locator('.template-card', { hasText: 'Button Input' }).click()
    const nextProject = page.waitForResponse(r => r.url().endsWith('/api/workbench/projects') && r.request().method() === 'POST')
    await newDialog.getByRole('button', { name: 'Create Project' }).click()
    const buttonProject = await (await nextProject).json()
    const buttonBuild = page.waitForResponse(r => r.url().endsWith(`/projects/${buttonProject.id}/build`), { timeout: 150_000 })
    await page.getByRole('button', { name: 'Build', exact: true }).click()
    assert.equal((await (await buttonBuild).json()).status, 'passed')
    await page.getByRole('tab', { name: 'Wiring Check' }).click()
    await page.getByText(/No wiring issues found/).first().waitFor()
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    const input = page.getByRole('button', { name: 'Hold Button', exact: true })
    await input.focus()
    await page.keyboard.down('Space')
    await page.waitForFunction(() => Number(document.querySelector('.led-lit')?.getAttribute('opacity')) > 0.5)
    await page.keyboard.up('Space')
    const buttonCapture = page.waitForResponse(r => r.url().endsWith(`/projects/${buttonProject.id}/recordings`))
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    const captured = await (await buttonCapture).json()
    assert.ok(captured.trace.some(e => e.pin === 'D13' && e.value === 1))

    // Analog input: a potentiometer slider drives the emulated ADC and the sketch's PWM output reacts.
    await page.getByRole('button', { name: 'New Project', exact: true }).click()
    const dimmerDialog = page.getByRole('dialog')
    await dimmerDialog.getByLabel('Project name', { exact: true }).fill('Browser dimmer experiment')
    await dimmerDialog.locator('.template-card', { hasText: 'Analog Dimmer' }).click()
    const dimmerCreated = page.waitForResponse(r => r.url().endsWith('/api/workbench/projects') && r.request().method() === 'POST')
    await dimmerDialog.getByRole('button', { name: 'Create Project' }).click()
    const dimmerProject = await (await dimmerCreated).json()
    assert.deepEqual(dimmerProject.circuit.parts.map(part => part.kind), ['potentiometer', 'resistor', 'led'])
    const dimmerBuild = page.waitForResponse(r => r.url().endsWith(`/projects/${dimmerProject.id}/build`), { timeout: 150_000 })
    await page.getByRole('button', { name: 'Build', exact: true }).click()
    assert.equal((await (await dimmerBuild).json()).status, 'passed')
    await page.getByRole('tab', { name: 'Wiring Check' }).click()
    await page.getByText(/No wiring issues found/).first().waitFor()
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    await page.getByRole('tab', { name: 'Serial' }).click()
    await page.getByText(/raw=512 duty=127/).last().waitFor({ timeout: 20_000 })
    // The LED's glow follows the measured duty of the pin that drives it through the resistor.
    await page.getByRole('button', { name: /On (49|50|51) % of the time, driven by D9/ }).waitFor({ timeout: 10_000 })
    await page.getByRole('slider', { name: /wiper position/ }).fill('100')
    await page.getByText(/raw=1023 duty=255/).last().waitFor({ timeout: 20_000 })
    await page.getByRole('button', { name: /On 100 % of the time, driven by D9/ }).waitFor({ timeout: 10_000 })
    await page.getByRole('tab', { name: 'Plotter' }).click()
    const plotSeries = page.getByRole('group', { name: 'Plotted series' })
    await plotSeries.getByRole('button', { name: /raw\s*1023/ }).waitFor({ timeout: 10_000 })
    await plotSeries.getByRole('button', { name: /duty\s*255/ }).waitFor()
    assert.match(await page.locator('.plotter .signal-summary').innerText(), /\d+ samples from \d+ serial lines/)
    await page.getByRole('tab', { name: 'Signals' }).click()
    await page.waitForFunction(() => /490\.\d Hz/.test(document.querySelector('.signal-measurements')?.textContent || ''), undefined, { timeout: 20_000 })
    const dimmerCapture = page.waitForResponse(r => r.url().endsWith(`/projects/${dimmerProject.id}/recordings`))
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    const dimmerTrace = (await (await dimmerCapture).json()).trace
    assert.ok(dimmerTrace.some(e => e.pin === 'A0' && e.volts === 2.5), 'initial stimulus recorded')
    assert.ok(dimmerTrace.some(e => e.pin === 'A0' && e.volts === 5), 'slider change recorded')
    assert.ok(dimmerTrace.some(e => e.pin === 'D9'), 'PWM edges recorded')

    // Ctrl/⌘ + Enter inside the editor builds if needed and runs, without typing a new line.
    await caretToEnd()
    await page.keyboard.insertText('// changed')
    // The edit must have reached the editor, or Run would reuse the last build and never ask for a new one.
    await page.getByText('Edited since the last build', { exact: true }).waitFor({ timeout: 10_000 })
    const lineCount = () => page.locator('.editor-footer span').first().innerText()
    const linesBefore = await lineCount()
    const isShortcutBuild = r => r.url().endsWith(`/projects/${dimmerProject.id}/build`) && r.request().method() === 'POST'
    const shortcutRequest = page.waitForRequest(r => isShortcutBuild({ url: () => r.url(), request: () => r }), { timeout: 20_000 })
    const shortcutBuild = page.waitForResponse(isShortcutBuild, { timeout: 150_000 })
    await page.keyboard.press('ControlOrMeta+Enter')
    await shortcutRequest.catch(async () => {
      const state = await page.evaluate(() => ({ focus: document.activeElement?.className || document.activeElement?.tagName, status: document.querySelector('.workbench-status')?.textContent, error: document.querySelector('.workbench-error')?.textContent }))
      assert.fail(`Ctrl/⌘ + Enter did not ask for a build: ${JSON.stringify(state)}`)
    })
    assert.equal((await (await shortcutBuild).json()).status, 'passed')
    await page.getByRole('button', { name: 'Stop', exact: true }).waitFor()
    assert.equal(await lineCount(), linesBefore, 'the shortcut must not edit the file')
    // Moving a part is layout only; editing the code stops the simulation and says so.
    await page.locator('.circuit-part').first().focus()
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(1200)
    assert.equal(await page.getByRole('button', { name: 'Stop', exact: true }).count(), 1, 'moving a part keeps the simulation running')
    await page.locator('.monaco-editor .view-lines').click()
    await page.keyboard.insertText(' again')
    await page.getByText(/Simulation stopped because the code or wiring changed/).waitFor()
    await page.getByRole('button', { name: 'Run', exact: true }).waitFor()
    // Removing a part says what went and puts it back in one click.
    // Parts are removed from their side panel, which Enter on the part opens.
    const led = page.locator('.circuit-part[aria-label^="LED "]')
    await led.focus()
    await page.keyboard.press('Enter')
    await page.locator('.circuit-drawer').getByRole('button', { name: 'Remove Part', exact: true }).click()
    await page.getByText('Removed LED and its connections.').waitFor()
    await page.getByRole('button', { name: 'Restore', exact: true }).click()
    await led.waitFor()
    // Delete on a focused part removes it the same way, and focus goes back to the canvas.
    await led.focus()
    await page.keyboard.press('Delete')
    await page.getByText('Removed LED and its connections.').waitFor()
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('circuit-canvas')), true, 'focus returns to the canvas after Delete')
    // + zooms while the canvas has focus; the toolbar shows the new level.
    await page.keyboard.press('+')
    await page.locator('.zoom-level', { hasText: '115%' }).waitFor()
    await page.getByRole('button', { name: 'Restore', exact: true }).click()
    await led.waitFor()
  }

  // Raspberry Pi Python: simulated RPi.GPIO/gpiozero on a virtual clock, with the same analyzer and circuit view.
  {
    const piDialog = async (template, name) => {
      await page.getByRole('button', { name: 'New Project', exact: true }).click()
      const dialog = page.getByRole('dialog')
      await dialog.getByLabel('Project name', { exact: true }).fill(name)
      await pick(dialog.getByLabel('Target board'), 'pi4')
      await dialog.locator('.template-card', { hasText: template }).click()
      const created = page.waitForResponse(r => r.url().endsWith('/api/workbench/projects') && r.request().method() === 'POST')
      await dialog.getByRole('button', { name: 'Create Project' }).click()
      return (await created).json()
    }
    const piBlink = await piDialog('Blink and Observe', 'Browser Pi blink')
    assert.deepEqual(piBlink.circuit.parts.map(part => part.kind), ['resistor', 'led'])
    const piCheck = page.waitForResponse(r => r.url().endsWith(`/projects/${piBlink.id}/build`))
    await page.getByRole('button', { name: 'Check Syntax', exact: true }).click()
    assert.equal((await (await piCheck).json()).status, 'passed')
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    await page.getByRole('tab', { name: 'Serial' }).click()
    await page.getByText(/LED blinking on GPIO17/).last().waitFor({ timeout: 90_000 })
    await page.getByRole('tab', { name: 'Signals' }).click()
    await page.waitForFunction(() => /0\.500 Hz/.test(document.querySelector('.signal-measurements')?.textContent || ''), undefined, { timeout: 30_000 })
    assert.match(await page.locator('.signal-measurements').innerText(), /GPIO17[\s\S]*50\.0 %/)
    const piBlinkCapture = page.waitForResponse(r => r.url().endsWith(`/projects/${piBlink.id}/recordings`))
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    const piBlinkRun = await (await piBlinkCapture).json()
    assert.equal(piBlinkRun.engine, 'pyodide-rpi-gpio-sim')
    assert.ok(piBlinkRun.trace.some(e => e.pin === 'GPIO17' && e.value === 1))

    const piButton = await piDialog('Button Input', 'Browser Pi button')
    const piButtonCheck = page.waitForResponse(r => r.url().endsWith(`/projects/${piButton.id}/build`))
    await page.getByRole('button', { name: 'Check Syntax', exact: true }).click()
    assert.equal((await (await piButtonCheck).json()).status, 'passed')
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    const hold = page.getByRole('button', { name: 'Hold Button', exact: true })
    // Wait for the interpreter to start: simulated time only advances once the script is running.
    await page.waitForFunction(() => /(0\.[1-9]\d|[1-9]\.\d\d) s simulated/.test(document.querySelector('.workbench-status')?.textContent || ''), undefined, { timeout: 90_000 })
    await hold.focus()
    await page.keyboard.down('Space')
    await page.getByRole('button', { name: /On 100 % of the time, driven by GPIO17/ }).waitFor({ timeout: 10_000 })
    await page.keyboard.up('Space')
    await page.getByRole('button', { name: /On 0 % of the time, driven by GPIO17/ }).waitFor({ timeout: 10_000 })
    const piButtonCapture = page.waitForResponse(r => r.url().endsWith(`/projects/${piButton.id}/recordings`))
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    const piTrace = (await (await piButtonCapture).json()).trace
    assert.ok(piTrace.some(e => e.pin === 'GPIO2' && e.value === 0), 'pressing pulls the pull-up input low')
    assert.ok(piTrace.some(e => e.pin === 'GPIO17' && e.value === 1), 'the gpiozero callback lit the LED')
  }

  // Typing to a running program, a Python worker without network access, and deleting a project.
  {
    const script = 'import js\nprint("fetch:", getattr(js, "fetch", None))\nname = input("Name? ")\nprint("hello", name)\n'
    await page.locator('input[aria-label="Import project file"]').setInputFiles({ name: 'greeter.py', mimeType: 'text/x-python', buffer: Buffer.from(script) })
    await page.locator('.code-surface .surface-title', { hasText: 'greeter.py' }).waitFor()
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    await page.getByRole('tab', { name: 'Serial' }).click()
    const typed = page.getByLabel('Serial Input')
    await page.locator('.serial-output', { hasText: 'Name?' }).waitFor({ timeout: 180_000 })
    assert.match(await page.locator('.serial-output').innerText(), /fetch: None/, 'user code cannot reach fetch')
    await typed.fill('Ada')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await page.locator('.serial-output', { hasText: 'hello Ada' }).waitFor({ timeout: 30_000 })
    assert.equal(await typed.inputValue(), '')
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    // Switching projects opens the one chosen, not the one that was already open.
    const doomed = await valueOf(page.locator('#project-switcher'))
    await pick(page.locator('#project-switcher'), { label: 'Browser Pi blink' })
    await page.locator('.code-surface .surface-title', { hasText: 'main.py' }).waitFor()
    await pick(page.locator('#project-switcher'), doomed)
    await page.locator('.code-surface .surface-title', { hasText: 'greeter.py' }).waitFor()
    await page.getByRole('button', { name: 'Delete Project' }).click()
    // Studio's Select keeps its options out of the page until it opens, so wait for the delete itself and for the switcher to move on.
    const deleted = page.waitForResponse(response => response.request().method() === 'DELETE' && response.url().endsWith(`/api/workbench/projects/${doomed}`), { timeout: 15_000 })
    await page.getByRole('button', { name: 'Confirm Delete' }).click()
    assert.equal((await deleted).ok(), true, 'Studio deletes the project')
    await page.waitForFunction(id => document.querySelector('#project-switcher')?.getAttribute('data-value') !== id, doomed, { timeout: 15_000 })
    assert.equal((await page.request.get(`${origin}/api/workbench/projects/${doomed}`)).status(), 404)
  }

  // Servo and buzzer: what the part shows is derived from the pulses the running program puts on its pin.
  {
    const create = async (board, template, name) => {
      await page.getByRole('button', { name: 'New Project', exact: true }).click()
      const dialog = page.getByRole('dialog')
      await dialog.getByLabel('Project name', { exact: true }).fill(name)
      await pick(dialog.getByLabel('Target board'), board)
      await dialog.locator('.template-card', { hasText: template }).click()
      const created = page.waitForResponse(r => r.url().endsWith('/api/workbench/projects') && r.request().method() === 'POST')
      await dialog.getByRole('button', { name: 'Create Project' }).click()
      return (await created).json()
    }
    const buildAndRun = async (project, label) => {
      const built = page.waitForResponse(r => r.url().endsWith(`/projects/${project.id}/build`), { timeout: 150_000 })
      await page.getByRole('button', { name: label, exact: true }).click()
      const result = await (await built).json()
      assert.equal(result.status, 'passed', result.output)
      await page.getByRole('button', { name: 'Run', exact: true }).click()
    }
    const part = name => page.getByRole('button', { name })
    if (cli.arduinoCli) {
      const servo = await create('uno', 'Servo Control', 'Browser servo experiment')
      await buildAndRun(servo, 'Build')
      await part(/Servo at 90 degrees, driven by D9/).waitFor({ timeout: 20_000 })
      await page.getByRole('slider', { name: /wiper position/ }).fill('100')
      await part(/Servo at 180 degrees, driven by D9/).waitFor({ timeout: 20_000 })
      await page.getByRole('slider', { name: /wiper position/ }).fill('0')
      await part(/Servo at 0 degrees, driven by D9/).waitFor({ timeout: 20_000 })
      await page.getByRole('button', { name: 'Stop', exact: true }).click()

      const buzzer = await create('uno', 'Buzzer Melody', 'Browser buzzer experiment')
      await buildAndRun(buzzer, 'Build')
      const sound = page.getByRole('button', { name: /Sound Off/ })
      await sound.click()
      assert.equal(await page.getByRole('button', { name: /Sound On/ }).getAttribute('aria-pressed'), 'true')
      await part(/Buzzer sounding (262|330|392|523) hertz, driven by D8/).waitFor({ timeout: 20_000 })
      await part(/Buzzer silent, driven by D8/).waitFor({ timeout: 20_000 })
      await page.getByRole('button', { name: /Sound On/ }).click()
      await page.getByRole('button', { name: 'Stop', exact: true }).click()
    }
    const piServo = await create('pi4', 'Servo Control', 'Browser Pi servo')
    await buildAndRun(piServo, 'Check Syntax')
    await part(/Servo at 180 degrees, driven by GPIO18/).waitFor({ timeout: 90_000 })
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
  }

  // A catalog example opens as a real Studio project with its source and circuit.
  {
    await page.goto(origin + '/projects/arduino-potentiometer-dimmer', { waitUntil: 'networkidle' })
    const opened = page.waitForResponse(r => r.url().endsWith('/api/workbench/examples/arduino-potentiometer-dimmer'))
    await page.getByRole('button', { name: 'Open in Studio' }).first().click()
    const example = await (await opened).json()
    assert.deepEqual(example.circuit.parts.map(part => part.kind), ['potentiometer', 'resistor', 'led'])
    await page.waitForURL(origin + '/studio')
    await page.locator('.monaco-editor').first().waitFor()
    assert.equal(await page.getByLabel('Project name', { exact: true }).first().inputValue(), 'Arduino Potentiometer Dimmer')
    await page.waitForFunction(() => /POT_PIN\s*=\s*A0/.test(document.querySelector('.monaco-editor')?.textContent || ''))
  }

  // "New project" opened while Studio is still loading stays open when the last project arrives.
  {
    let release
    const gate = new Promise(resolve => { release = resolve })
    const holdList = async route => { if (route.request().method() === 'GET') await gate; await route.continue() }
    await page.route('**/api/workbench/projects', holdList)
    await page.goto(origin + '/studio', { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: 'New Project', exact: true }).click()
    await page.getByRole('dialog').waitFor()
    release()
    await page.locator('.monaco-editor').first().waitFor()
    assert.equal(await page.getByRole('dialog').count(), 1, 'loading the last project must not close the dialog')
    await page.unroute('**/api/workbench/projects', holdList)
    await page.getByRole('button', { name: 'Close New Project' }).click()
  }

  // Real Python parser path, without execution or an API key.
  const syntax = await page.request.post(origin + '/api/compile', { data: {
    deviceMode: 'raspberry-pi', files: [{ name: 'main.py', content: 'raise RuntimeError("never executed")' }],
  } })
  assert.equal((await syntax.json()).valid, true)
  // A failed save preserves a recoverable draft, then resumes server persistence.
  const activeId = await page.evaluate(() => localStorage.getItem('projectcraft:last-project'))
  const recoveryProject = await (await page.request.get(`${origin}/api/workbench/projects/${activeId}`)).json()
  const recoveryUrl = `${origin}/api/workbench/projects/${recoveryProject.id}`
  const failSave = async route => {
    if (route.request().method() === 'PUT') await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Validation: simulated save interruption' }) })
    else await route.continue()
  }
  await page.route(recoveryUrl, failSave)
  // Prepended: Monaco renders only visible lines, so the marker must stay in view after reload.
  await replaceSource('// recovered browser draft\n' + recoveryProject.files[0].content)
  await page.getByRole('alert').filter({ hasText: 'simulated save interruption' }).waitFor()
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.monaco-editor').first().waitFor()
  assert.match(await page.locator('.monaco-editor').first().innerText(), /recovered\s+browser\s+draft/)
  await page.getByRole('alert').filter({ hasText: 'simulated save interruption' }).waitFor()
  await page.unroute(recoveryUrl, failSave)
  const recoveredSave = page.waitForResponse(r => r.url() === recoveryUrl && r.request().method() === 'PUT' && r.ok())
  await page.keyboard.press('ControlOrMeta+s')
  await recoveredSave
  const recovered = await (await page.request.get(recoveryUrl)).json()
  assert.match(recovered.files[0].content, /recovered browser draft/)

  // These deterministic proposals exercise review controls without calling an AI service.
  const proposalBody = { baseRevision: recovered.revision, files: [{ ...recovered.files[0], content: '// reviewed proposal\n' + recovered.files[0].content }], explanation: 'Browser validation of explicit review' }
  await page.request.post(recoveryUrl + '/patches', { data: proposalBody })
  await page.getByRole('button', { name: 'Assistant', exact: true }).click()
  await page.getByRole('button', { name: 'Reject', exact: true }).click()
  assert.equal((await (await page.request.get(recoveryUrl)).json()).revision, recovered.revision)
  await page.getByRole('button', { name: 'Close Assistant' }).click()
  await page.request.post(recoveryUrl + '/patches', { data: proposalBody })
  await page.getByRole('button', { name: 'Assistant', exact: true }).click()
  await page.getByRole('button', { name: 'Apply Changes', exact: true }).click()
  await page.waitForFunction(() => /reviewed\s+proposal/.test(document.querySelector('.monaco-editor')?.textContent || ''))
  const applied = await (await page.request.get(recoveryUrl)).json()
  assert.equal(applied.revision, recovered.revision + 1)
  await page.getByRole('button', { name: 'Close Assistant' }).click()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await page.waitForFunction(() => !/reviewed\s+proposal/.test(document.querySelector('.monaco-editor')?.textContent || ''))
  assert.deepEqual((await (await page.request.get(recoveryUrl)).json()).files, recovered.files)
  // Redo brings the change back, and Undo returns again without losing either version.
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await page.waitForFunction(() => /reviewed\s+proposal/.test(document.querySelector('.monaco-editor')?.textContent || ''))
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await page.waitForFunction(() => !/reviewed\s+proposal/.test(document.querySelector('.monaco-editor')?.textContent || ''))

  // Assistant loop end to end, driven by a scripted OpenAI-compatible endpoint (a test double, not an AI model):
  // read → exact edit → real draft build → one proposal with its verification → user applies.
  const llmRequests = []
  const llm = http.createServer(async (request, response) => {
    let raw = ''
    for await (const chunk of request) raw += chunk
    const body = JSON.parse(raw)
    llmRequests.push(body)
    const step = body.messages.filter(m => m.role === 'tool').length
    const call = [['READ_FILE', { path: 'sketch.ino' }], ['EDIT_FILE', { path: 'sketch.ino', old_text: 'delay(1000);', new_text: 'delay(250);', replace_all: true }], ['CHECK_PROJECT', {}], ['RUN_SIMULATION', { seconds: 3 }]][step]
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const send = data => response.write(`data: ${JSON.stringify(data)}\n\n`)
    if (call) {
      send({ choices: [{ delta: { tool_calls: [{ index: 0, id: `call_${step}`, type: 'function', function: { name: call[0], arguments: JSON.stringify(call[1]) } }] } }] })
      send({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })
    } else {
      send({ choices: [{ delta: { content: 'Changed both delays to **250 ms** in `sketch.ino`, so the LED blinks twice per second.' } }] })
      send({ choices: [{ delta: {}, finish_reason: 'stop' }] })
    }
    response.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => llm.listen(0, '127.0.0.1', resolve))
  try {
    const agentProject = await (await page.request.post(origin + '/api/workbench/projects', { data: { name: 'Browser assistant experiment', template: 'blink' } })).json()
    const agentUrl = `${origin}/api/workbench/projects/${agentProject.id}`
    await page.evaluate(([id, port]) => {
      localStorage.setItem('projectcraft:last-project', id)
      localStorage.setItem('studio-model-sections', JSON.stringify([{ id: 'scripted', name: 'Scripted test endpoint', provider: 'custom', apiKey: '', model: 'scripted', baseUrl: `http://127.0.0.1:${port}/v1`, supportsNativeTools: true, isActive: true, addedAt: 0 }]))
    }, [agentProject.id, llm.address().port])
    await page.reload({ waitUntil: 'networkidle' })
    await page.locator('.monaco-editor').first().waitFor()
    await page.getByRole('button', { name: 'Assistant', exact: true }).click()
    await page.getByRole('button', { name: 'Mode: Explain' }).click()
    await page.getByRole('menuitemradio', { name: /^Modify/ }).click()
    await page.locator('#assistant-input').fill('Make the LED blink twice per second')
    await page.getByRole('button', { name: 'Send Message' }).click()
    const proposal = page.getByRole('region', { name: 'Proposed changes' })
    await proposal.waitFor({ timeout: 150_000 })
    const proposalText = await proposal.innerText()
    assert.match(proposalText, cli.arduinoCli ? /Draft build passed/ : /Draft build unavailable/)
    assert.match(proposalText, /Wiring check clean|wiring finding/)
    assert.match(proposalText, /\+2\s+−2/)
    assert.equal(await proposal.locator('.diff-line.add').count(), 2)
    const steps = await page.getByRole('list', { name: 'Assistant steps' }).innerText()
    assert.match(steps, /Read File[\s\S]*Edit File[\s\S]*Build Project[\s\S]*Run Simulation/)
    // RUN_SIMULATION ran in this browser on the draft and the backend measured the trace: delay(250) twice = about 2 Hz at 50 % (serial printing adds a fraction of a millisecond).
    const simulated = llmRequests.at(-1).messages.filter(m => m.role === 'tool').at(-1).content
    if (cli.arduinoCli) {
      assert.match(simulated, /^Simulation of your draft · avr8js-atmega328p/)
      assert.match(simulated, /D13: .*1\.99\d Hz.*duty 50\.0 %/)
      assert.match(simulated, /UART text \(\d+ chars.*LED on/)
    } else assert.match(simulated, /^ERROR/)
    await page.locator('.assistant-message.assistant strong', { hasText: '250 ms' }).waitFor()
    assert.match(llmRequests[0].messages.at(-1).content, /^<project-state>[\s\S]*Make the LED blink twice per second$/)
    assert.ok(llmRequests[0].tools.some(t => t.function.name === 'EDIT_FILE'))
    assert.equal((await (await page.request.get(agentUrl)).json()).revision, 1, 'nothing is saved before the user applies')
    await proposal.getByRole('button', { name: 'Apply Changes' }).click()
    await page.waitForFunction(() => /delay\(250\)/.test(document.querySelector('.monaco-editor')?.textContent || ''))
    const appliedAgent = await (await page.request.get(agentUrl)).json()
    assert.equal(appliedAgent.revision, 2)
    assert.equal(appliedAgent.files[0].content.match(/delay\(250\);/g).length, 2)
    await page.getByRole('button', { name: 'Close Assistant' }).click()
  } finally {
    llm.close()
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(origin + '/studio', { waitUntil: 'networkidle' })
  await page.getByRole('tablist', { name: 'Work Surface' }).getByRole('tab', { name: 'Circuit' }).click()
  await page.getByRole('img', { name: /circuit diagram/ }).waitFor()
  await page.getByRole('button', { name: 'Open Workspace Navigation' }).click()
  await page.getByRole('button', { name: 'New Project', exact: true }).click()
  await page.getByRole('dialog').waitFor()
  assert.equal(await page.locator('body').evaluate(el => el.scrollWidth <= window.innerWidth), true)
  assert.deepEqual(errors, [])
  console.log(`[${browserName}] ` + 'Project creation, local editor, build/availability, firmware capture, stale status, export/import, assistant draft-verify-review loop, serial plotter, LED glow, Raspberry Pi simulation, servo and buzzer, catalog examples, slow-load dialog, and mobile circuit checks passed.')
} finally {
  await browser.close()
}
