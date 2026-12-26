import { chromium } from '@playwright/test'
import fs from 'node:fs'

const browser = await chromium.connectOverCDP(
  'http://127.0.0.1:9222'
)

try {
  const context = browser.contexts()[0]
  const page = context.pages().find(p =>
    p.url().startsWith('http://localhost:5173')
  )

  if (!page) throw new Error('Daywise page unavailable.')

  await page.bringToFront()
  await page.setViewportSize({ width: 1440, height: 900 })

  const modules = [
    { name: 'My Day', file: '01-my-day' },
    { name: 'Tasks', file: '02-tasks' },
    { name: 'Planner', file: '03-planner' },
    { name: 'Vault', file: '04-vault' },
    { name: 'Habits', file: '05-habits' },
    { name: 'Focus', file: '06-focus' },
    { name: 'Insights', file: '07-insights' },
    { name: 'Settings', file: '08-settings' },
  ]

  const results = []
  const errors = []

  page.on('pageerror', e => errors.push(e.message))

  // Settings is located outside the first workspace nav.
  async function openSettings() {
    const settings = page.getByText('Settings', { exact: true })
    const count = await settings.count()

    for (let i = 0; i < count; i++) {
      const item = settings.nth(i)
      if (await item.isVisible()) {
        await item.click()
        await page.waitForTimeout(700)

        if (await page.locator('#ds-appearance').isVisible()) return
      }
    }

    throw new Error('Could not open Settings.')
  }

  async function navigateModule(name) {
    if (name === 'Settings') {
      await openSettings()
      return
    }

    const nav = page.locator('nav').first()
    const item = nav.getByText(name, { exact: true }).first()

    if (!(await item.isVisible())) {
      throw new Error(`Module navigation unavailable: ${name}`)
    }

    await item.click()
    await page.waitForTimeout(900)
  }

  async function changeTheme(theme) {
    await openSettings()

    const selector = page.locator('#ds-appearance')

    await selector.selectOption(theme.toLowerCase())
    await page.waitForTimeout(1200)

    const actual = await page.evaluate(() => ({
      theme: document.documentElement.getAttribute('data-theme'),
      background: getComputedStyle(document.body).backgroundColor,
      color: getComputedStyle(document.body).color,
    }))

    if (actual.theme !== theme.toLowerCase()) {
      throw new Error(`Theme verification failed: ${theme}`)
    }

    console.log(`Verified ${theme} mode.`)
    return actual
  }

  async function capture(theme) {
    console.log(`\n=== ${theme.toUpperCase()} MODE ===`)

    const appearance = await changeTheme(theme)
    const folder = `assessment/app-tabs/${theme.toLowerCase()}-mode`

    for (const module of modules) {
      await navigateModule(module.name)

      const actualTheme = await page.evaluate(
        () => document.documentElement.getAttribute('data-theme')
      )

      if (actualTheme !== theme.toLowerCase()) {
        throw new Error(`Wrong theme on ${module.name}`)
      }

      const path = `${folder}/${module.file}.png`

      await page.screenshot({
        path,
        fullPage: false,
        animations: 'allow',
      })

      if (!fs.existsSync(path) || fs.statSync(path).size === 0) {
        throw new Error(`Screenshot missing: ${path}`)
      }

      results.push({
        theme,
        module: module.name,
        path,
        verifiedTheme: actualTheme,
        appearance,
      })

      console.log(`PASS: ${module.name}`)
    }
  }

  await capture('Light')
  await capture('Dark')

  if (results.length !== 16) {
    throw new Error(`Expected 16 screenshots, got ${results.length}`)
  }

  if (errors.length) {
    throw new Error(`Browser errors: ${errors.join('; ')}`)
  }

  const report = {
    capturedAt: new Date().toISOString(),
    viewport: '1440x900',
    expectedScreenshots: 16,
    actualScreenshots: results.length,
    browserErrors: errors,
    results,
    status: 'PASS',
  }

  fs.writeFileSync(
    'assessment/app-tabs/assessment-report.json',
    JSON.stringify(report, null, 2)
  )

  console.log('\nALL 16 SCREENSHOTS VERIFIED.')

  await navigateModule('My Day')

} finally {
  await browser.close()
}
