import { test, expect } from '@playwright/test'
import { existsSync, mkdirSync } from 'node:fs'

const statePath = '.auth/dev-user.json'

test('authenticate development account', async ({ browser }) => {

  // Allow sufficient time for manual Google authentication.
  test.setTimeout(360000)

  mkdirSync('.auth', { recursive: true })

  const context = existsSync(statePath)
    ? await browser.newContext({ storageState: statePath })
    : await browser.newContext()

  const page = await context.newPage()

  console.log('\n=== MANUAL GOOGLE AUTHENTICATION ===')
  console.log('Complete Google sign-in in Chromium.')
  console.log('Wait for Daywise My Day workspace.')
  console.log('Maximum waiting time: 6 minutes.')

  await page.goto('/')

  await expect(page.locator('.day-hero')).toBeVisible({
    timeout: 330000,
  })

  console.log('\nMy Day banner detected.')

  await context.storageState({
    path: statePath,
  })

  console.log('Development session saved successfully.')

  await context.close()
})
