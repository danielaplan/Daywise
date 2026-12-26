import { test, expect } from '@playwright/test'

const viewports = [
  { name: 'desktop-1440x900', width: 1440, height: 900 },
  { name: 'tablet-768x1024', width: 768, height: 1024 },
  { name: 'mobile-390x844', width: 390, height: 844 },
  { name: 'small-mobile-320x568', width: 320, height: 568 },
]

const themes = ['light', 'dark'] as const

for (const viewport of viewports) {
  for (const theme of themes) {
    test(`${viewport.name}-${theme}`, async ({ page }) => {
      const errors: string[] = []

      page.on('pageerror', error => errors.push(error.message))

      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      })

      await page.goto('/')

      const hero = page.locator('.day-hero')

      await expect(hero).toBeVisible({ timeout: 30000 })

      await page.evaluate((selectedTheme) => {
        document.documentElement.setAttribute(
          'data-theme',
          selectedTheme
        )
      }, theme)

      await expect(page.locator('html')).toHaveAttribute(
        'data-theme',
        theme
      )

      const landscape = hero.locator('.dw-living-landscape')

      await expect(landscape).toBeVisible()

      await page.waitForTimeout(500)

      // Save screenshot before layout assertions.
      await page.screenshot({
        path: `assessment/banner/baseline/${viewport.name}-${theme}.png`,
        fullPage: false,
        animations: 'allow',
      })

      const dimensions = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        heroWidth: document.querySelector('.day-hero')?.getBoundingClientRect().width,
        heroHeight: document.querySelector('.day-hero')?.getBoundingClientRect().height,
      }))

      console.log(`${viewport.name}-${theme}:`, dimensions)

      expect(dimensions.documentWidth).toBeLessThanOrEqual(
        dimensions.viewportWidth
      )

      expect(dimensions.heroWidth).toBeGreaterThan(0)
      expect(dimensions.heroHeight).toBeGreaterThan(0)

      expect(errors).toEqual([])
    })
  }
}
