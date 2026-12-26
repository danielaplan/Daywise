import { chromium } from '@playwright/test'
import fs from 'node:fs'

const browser = await chromium.connectOverCDP(
  'http://127.0.0.1:9222'
)

const context = browser.contexts()[0]

if (!context) throw new Error('Chrome context not found.')

const pages = context.pages()

const page = pages.find(p =>
  p.url().startsWith('http://localhost:5173')
)

if (!page) {
  throw new Error('Authenticated Daywise tab not found.')
}

await page.bringToFront()

const hero = page.locator('.day-hero')

if (await hero.count() === 0) {
  throw new Error('My Day banner not found. Confirm the workspace is open.')
}

await hero.waitFor({ state: 'visible', timeout: 15000 })

const errors = []

page.on('pageerror', error => errors.push(error.message))

const viewports = [
  { name: 'desktop-1440x900', width: 1440, height: 900 },
  { name: 'tablet-768x1024', width: 768, height: 1024 },
  { name: 'mobile-390x844', width: 390, height: 844 },
  { name: 'small-mobile-320x568', width: 320, height: 568 },
]

const results = []

for (const viewport of viewports) {
  await page.setViewportSize({
    width: viewport.width,
    height: viewport.height,
  })

  await page.waitForTimeout(700)

  const details = await page.evaluate(() => {
    const banner = document.querySelector('.day-hero')
    const content = document.querySelector('.hero-content')
    const landscape = banner?.querySelector('.dw-living-landscape')

    const rect = element => {
      if (!element) return null
      const r = element.getBoundingClientRect()
      return {
        x: Math.round(r.x),
        y: Math.round(r.y),
        width: Math.round(r.width),
        height: Math.round(r.height),
      }
    }

    return {
      theme: document.documentElement.getAttribute('data-theme'),
      htmlClass: document.documentElement.className,
      bodyClass: document.body.className,
      banner: rect(banner),
      content: rect(content),
      landscape: rect(landscape),
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      localStorageKeys: Object.keys(localStorage),
      buttons: [...document.querySelectorAll('button')]
        .map(b => ({
          text: b.innerText.trim(),
          label: b.getAttribute('aria-label'),
          title: b.getAttribute('title'),
        }))
        .filter(b => b.text || b.label || b.title),
      svgCount: banner?.querySelectorAll('svg').length ?? 0,
      imageCount: banner?.querySelectorAll('img').length ?? 0,
    }
  })

  const screenshotPath =
    `assessment/banner/baseline/${viewport.name}-current-theme.png`

  await page.screenshot({
    path: screenshotPath,
    fullPage: false,
    animations: 'allow',
  })

  results.push({
    viewport: viewport.name,
    ...details,
    screenshot: screenshotPath,
  })

  console.log(`Captured: ${viewport.name}`)
}

const report = {
  date: new Date().toISOString(),
  url: page.url(),
  results,
  browserErrors: errors,
}

fs.writeFileSync(
  'assessment/banner/baseline/assessment-report.json',
  JSON.stringify(report, null, 2)
)

console.log('\n=== THEME AND BANNER DIAGNOSTICS ===')
console.log(JSON.stringify(report, null, 2))

await browser.close()
