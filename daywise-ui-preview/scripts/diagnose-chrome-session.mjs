import { chromium } from '@playwright/test'

const browser = await chromium.connectOverCDP(
  'http://127.0.0.1:9222'
)

const context = browser.contexts()[0]

if (!context) throw new Error('No Chrome context found.')

console.log('\n=== CHROME PAGE DIAGNOSTIC ===')

for (const page of context.pages()) {
  const result = await page.evaluate(() => ({
    title: document.title,
    origin: location.origin,
    pathname: location.pathname,
    readyState: document.readyState,
    bodyText: document.body.innerText.slice(0, 700),
    dayHero: !!document.querySelector('.day-hero'),
    welcomeScene: !!document.querySelector('.welcome-scene'),
    settingsVisible: !!document.querySelector('.settings'),
    loginButtons: [...document.querySelectorAll('button')]
      .map(b => b.innerText.trim())
      .filter(t => /google|continue|sign in|log in/i.test(t)),
  })).catch(error => ({
    error: error.message
  }))

  console.log(JSON.stringify(result, null, 2))
}

// Disconnect without closing Chrome.
await browser.close()
