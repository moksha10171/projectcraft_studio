import assert from 'node:assert/strict'
import AxeBuilder from '@axe-core/playwright'
import { browserName, launchBrowser } from './launch-browser.mjs'

// Automated WCAG checks (axe-core) over the main pages and Studio states. Use a disposable instance.
// Automated rules catch only part of accessibility; keyboard and screen-reader testing are still needed.
const origin = process.env.STUDIO_ORIGIN || 'http://localhost:3000'
// PLAYWRIGHT_BROWSER picks chromium (default), firefox or webkit; see launch-browser.mjs.
const browser = await launchBrowser()
const failures = []
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  page.setDefaultTimeout(90_000) // The first Python run and slow CI machines need more than Playwright's 30 s.
  const scan = async label => {
    await page.waitForTimeout(250)
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .exclude('.monaco-editor') // Third-party editor with its own accessibility mode.
      .analyze()
    for (const v of result.violations) failures.push({ label, rule: v.id, impact: v.impact, help: v.help, count: v.nodes.length, targets: v.nodes.slice(0, 4).map(n => `${n.target.join(' ')} :: ${(n.any[0]?.message || n.failureSummary || '').split('\n')[0].slice(0, 150)}`) })
  }
  for (const path of ['/', '/docs', '/projects', '/resources', '/search', '/privacy', '/cookies', '/terms', '/missing-page', '/projects/arduino-led-blink', '/resources/arduino', '/resources/arduino/arduino-uno-r4-wifi', '/resources/arduino/lcd-16x2', '/resources/esp32/esp32-devkit-v1', '/resources/raspberry-pi/raspberry-pi-4', '/resources/components/carbon-film-resistor']) {
    await page.goto(origin + path, { waitUntil: 'networkidle' })
    await scan(path)
  }

  const project = await (await page.request.post(origin + '/api/workbench/projects', { data: { name: 'Accessibility check', boardId: 'pi4', template: 'button' } })).json()
  await page.goto(origin + '/studio', { waitUntil: 'networkidle' })
  await page.evaluate(id => localStorage.setItem('projectcraft:last-project', id), project.id)
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.monaco-editor').first().waitFor()
  await scan('studio dark')
  const built = page.waitForResponse(r => r.url().endsWith(`/projects/${project.id}/build`))
  await page.getByRole('button', { name: 'Check Syntax', exact: true }).click(); await built
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await page.waitForFunction(() => /(0\.[1-9]\d|[1-9]\.\d\d) s simulated/.test(document.querySelector('.workbench-status')?.textContent || ''), undefined, { timeout: 90_000 })
  for (const tab of ['Serial', 'Plotter', 'Signals']) { await page.getByRole('tab', { name: tab }).click(); await scan(`studio running · ${tab}`) }
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  for (const tab of ['Run History', 'Compare', 'Wiring Check', 'Notes', 'Build Output', 'Problems']) { await page.getByRole('tab', { name: tab }).click(); await scan(`studio · ${tab}`) }
  await page.request.post(`${origin}/api/workbench/projects/${project.id}/patches`, { data: { baseRevision: 1, files: [{ ...project.files[0], content: '# reviewed\n' + project.files[0].content }], explanation: 'Accessibility check proposal' } })
  await page.reload({ waitUntil: 'networkidle' }); await page.locator('.monaco-editor').first().waitFor()
  await page.getByRole('button', { name: 'Assistant', exact: true }).click()
  await page.getByRole('region', { name: 'Proposed changes' }).waitFor()
  await scan('assistant with proposal')
  await page.getByRole('button', { name: 'Mode: Explain' }).click(); await page.getByRole('menuitemradio', { name: /^Explain/ }).waitFor(); await scan('assistant mode menu'); await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^AI Model:/ }).click(); await page.getByRole('button', { name: 'Add Provider' }).click(); await scan('assistant provider settings')
  await page.getByRole('button', { name: 'Back To Assistant' }).click(); await page.getByRole('button', { name: 'Close Assistant' }).click()
  await page.getByRole('button', { name: 'Toggle Color Theme' }).click(); await scan('studio light')
  await page.getByRole('button', { name: 'Assistant', exact: true }).click()
  await page.getByRole('region', { name: 'Proposed changes' }).waitFor(); await scan('assistant light')
  await page.getByRole('button', { name: /^AI Model:/ }).click(); await scan('assistant provider settings light')
  await page.getByRole('button', { name: 'Back To Assistant' }).click(); await page.getByRole('button', { name: 'Close Assistant' }).click()
  await page.getByRole('button', { name: 'New Project', exact: true }).click(); await page.getByRole('dialog').waitFor(); await scan('new project dialog light')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Studio Settings' }).click(); await page.locator('.setup-list, .setup-error').first().waitFor(); await scan('settings with setup light')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(origin + '/studio', { waitUntil: 'networkidle' }); await page.locator('.monaco-editor').first().waitFor(); await scan('studio phone')
} finally {
  await browser.close()
}
const blocking = failures.filter(f => f.impact === 'serious' || f.impact === 'critical')
if (process.env.A11Y_REPORT) console.log(JSON.stringify(failures, null, 1))
assert.deepEqual(blocking.map(f => `${f.label}: ${f.rule} (${f.count}) ${f.targets[0]}`), [])
console.log(`[${browserName}] Accessibility check passed: no serious or critical axe violations (${failures.length} lesser findings).`)
