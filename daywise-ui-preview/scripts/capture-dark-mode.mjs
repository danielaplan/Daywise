import { chromium } from '@playwright/test'
import fs from 'node:fs'

const browser = await chromium.connectOverCDP(
  'http://127.0.0.1:9222'
)

const context = browser.contexts()[0]

const page = context.pages().find(p =>
  p.url().startsWith('http://localhost:5173')
)

if (!page) throw new Error('Daywise tab not found.')

await page.bringToFront()

// Ensure Settings is open.
const settingsText = page.getByText('Settings', { exact: true })

if (!(await settingsText.first().isVisible())) {
  throw new Error('Settings page is not visible.')
}

console.log('\n=== APPLYING DARK MODE ===')

// Use the real application theme control.
const dark = page.getByText('Dark', { exact: true })

if (await dark.count() !== 1) {
  throw new Error('Dark theme control is not uniquely identifiable.')
}

await dark.click()
await page.waitForTimeout(1000)

// Verify actual application appearance.
const theme = await page.evaluate(() => {
  const body = getComputedStyle(document.body)

  return {
    htmlTheme: document.documentElement.getAttribute('data-theme'),
    htmlClass: document.documentElement.className,
    bodyBackground: body.backgroundColor,
    bodyColor: body.color,
  }
})

console.log(JSON.stringify(theme, null, 2))

// Capture each module using visible workspace navigation.
const modules = [
  'My Day',
  'Tasks',
  'Planner',
  'Vault',
  'Habits',
  'Focus',
  'Insights',
  'Settings',
]

const results = []

for (let i = 0; i < modules.length; i++) {
  const name = modules[i]

  console.log(`Capturing ${name}...`)

  // Select the navigation item, not an arbitrary heading.
  const nav = page.locator('nav').getByText(name, {
    exact: true,
  }).first()

  if (!(await nav.isVisible())) {
    throw new Error(`Navigation item not found: ${name}`)
  }

  await nav.click()
  await page.waitForTimeout(1000)

  const filename =
    `${String(i + 1).padStart(2, '0')}-${name.toLowerCase().replace(' ', '-')}-dark.png`

  const path = `assessment/app-tabs/dark-mode/${filename}`

  await page.screenshot({
    path,
    fullPage: false,
    animations: 'allow',
  })

  const dimensions = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    documentWidth: document.documentElement.scrollWidth,
  }))

  results.push({
    module: name,
    screenshot: filename,
    theme,
    dimensions,
  })

  console.log(`Saved: ${filename}`)
}

fs.writeFileSync(
  'assessment/app-tabs/dark-mode/assessment-report.json',
  JSON.stringify({
    capturedAt: new Date().toISOString(),
    theme: 'Dark',
    results,
  }, null, 2)
)

console.log('\n=== DARK MODE CAPTURE FINISHED ===')
console.log(JSON.stringify(results, null, 2))

await browser.close()
