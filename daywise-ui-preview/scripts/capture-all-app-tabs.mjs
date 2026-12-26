import { chromium } from '@playwright/test'
import fs from 'node:fs'

const browser = await chromium.connectOverCDP(
  'http://127.0.0.1:9222'
)

const context = browser.contexts()[0]

if (!context) throw new Error('Chrome context unavailable.')

const page = context.pages().find(p =>
  p.url().startsWith('http://localhost:5173')
)

if (!page) throw new Error('Daywise tab not found.')

await page.bringToFront()

const hero = page.locator('.day-hero')
const authenticated = await hero.count() > 0

if (!authenticated) {
  throw new Error(
    'My Day workspace unavailable. Complete development sign-in in Chrome first.'
  )
}

const modules = [
  { name: '01-my-day', label: /^My Day$/ },
  { name: '02-tasks', label: /^Tasks/ },
  { name: '03-planner', label: /^Planner$/ },
  { name: '04-vault', label: /^Vault$/ },
  { name: '05-habits', label: /^Habits$/ },
  { name: '06-focus', label: /^Focus$/ },
  { name: '07-insights', label: /^Insights$/ },
  { name: '08-settings', label: /^Settings$/ },
]

const results = []

for (const module of modules) {
  console.log(`Capturing ${module.name}`)

  const button = page.getByRole('button', {
    name: module.label,
  }).first()

  if (!await button.isVisible()) {
    throw new Error(`Navigation unavailable: ${module.name}`)
  }

  await button.click()
  await page.waitForTimeout(1000)

  const screenshot = `assessment/app-tabs/${module.name}.png`

  await page.screenshot({
    path: screenshot,
    fullPage: false,
    animations: 'allow',
  })

  const details = await page.evaluate(() => ({
    url: location.href,
    viewport: {
      width: innerWidth,
      height: innerHeight,
    },
    documentWidth: document.documentElement.scrollWidth,
    theme: document.documentElement.getAttribute('data-theme'),
  }))

  results.push({
    module: module.name,
    screenshot,
    ...details,
  })
}

fs.writeFileSync(
  'assessment/app-tabs/assessment-report.json',
  JSON.stringify({
    capturedAt: new Date().toISOString(),
    browser: 'Chrome via Playwright CDP',
    results,
  }, null, 2)
)

console.log('\n=== CAPTURE COMPLETE ===')
console.log(JSON.stringify(results, null, 2))

// Keep authenticated Chrome open.
