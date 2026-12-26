import { chromium } from '@playwright/test'

const browser = await chromium.connectOverCDP(
  'http://127.0.0.1:9222'
)

const context = browser.contexts()[0]
const page = context.pages().find(p =>
  p.url().startsWith('http://localhost:5173')
)

if (!page) throw new Error('Daywise tab unavailable.')

await page.bringToFront()

// Navigate to Settings.
const settings = page.getByText('Settings', { exact: true })

const visibleSettings = []

for (let i = 0; i < await settings.count(); i++) {
  if (await settings.nth(i).isVisible()) {
    visibleSettings.push(settings.nth(i))
  }
}

if (visibleSettings.length === 0) {
  throw new Error('Settings navigation unavailable.')
}

await visibleSettings[0].click()
await page.waitForTimeout(700)

const inspection = await page.evaluate(() => {
  const exact = ['System', 'Light', 'Dark']

  return {
    themeElements: [...document.querySelectorAll('*')]
      .filter(el =>
        exact.includes(el.textContent?.trim()) &&
        el.children.length === 0
      )
      .map(el => ({
        tag: el.tagName,
        text: el.textContent.trim(),
        role: el.getAttribute('role'),
        aria: el.getAttribute('aria-label'),
        pressed: el.getAttribute('aria-pressed'),
        checked: el.getAttribute('aria-checked'),
        parent: el.parentElement?.outerHTML.slice(0, 1200),
      })),

    navigation: [...document.querySelectorAll('nav')]
      .map(nav => nav.innerText),

    theme: {
      dataTheme: document.documentElement.getAttribute('data-theme'),
      bodyBackground: getComputedStyle(document.body).backgroundColor,
    },
  }
})

console.log(JSON.stringify(inspection, null, 2))

await browser.close()
