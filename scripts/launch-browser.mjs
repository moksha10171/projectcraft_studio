import { chromium, firefox, webkit } from 'playwright'

// Picks the engine for the browser checks. PLAYWRIGHT_BROWSER is chromium (default), firefox or webkit.
// PLAYWRIGHT_CHANNEL=chrome uses installed Google Chrome; PLAYWRIGHT_EXECUTABLE_PATH any binary of the chosen engine.
const ENGINES = { chromium, firefox, webkit }

export const browserName = (process.env.PLAYWRIGHT_BROWSER || 'chromium').trim().toLowerCase()

export async function launchBrowser() {
  const engine = ENGINES[browserName]
  if (!engine) throw new Error(`PLAYWRIGHT_BROWSER must be chromium, firefox or webkit, not "${process.env.PLAYWRIGHT_BROWSER}"`)
  const options = { headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined }
  // A channel is a branded Chromium build (Chrome, Edge), so it only applies to chromium.
  if (browserName === 'chromium') options.channel = process.env.PLAYWRIGHT_CHANNEL || undefined
  return engine.launch(options)
}
