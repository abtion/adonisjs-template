import { test } from '@japa/runner'
import { expect } from '@playwright/test'
import env from '#start/env'

const origin = `http://${env.get('HOST')}:${env.get('PORT')}`

test.group('Jobs dashboard', () => {
  test('renders under the CSP and keeps the app policy elsewhere', async ({ browser }) => {
    const context = await browser.newContext({
      baseURL: origin,
      httpCredentials: {
        username: env.get('JOBS_UI_USER')!,
        password: env.get('JOBS_UI_PASSWORD')!,
        origin,
      },
    })
    await context.addInitScript({
      content: `
        window.cspViolations = []
        document.addEventListener('securitypolicyviolation', (event) =>
          window.cspViolations.push(event.violatedDirective + ' ' + event.blockedURI)
        )`,
    })
    const page = await context.newPage()
    const cspViolations = () => page.evaluate('window.cspViolations')

    await page.goto('/jobs')
    await expect(page.getByRole('heading', { name: 'Queues' })).toBeVisible()
    await page.getByRole('link', { name: 'default' }).first().click()
    await expect(page).toHaveURL(/\/jobs\/default$/)
    await expect(page.getByText('Completed').first()).toBeVisible()
    expect(await cspViolations()).toEqual([])

    const signIn = await page.goto('/sign-in')
    expect(signIn?.headers()['content-security-policy']).toContain("'strict-dynamic'")

    await context.close()
  })

  test('requires the jobs credentials', async ({ browser }) => {
    const context = await browser.newContext({ baseURL: origin })
    const page = await context.newPage()

    const response = await page.goto('/jobs')

    expect(response?.status()).toBe(401)
    await context.close()
  })
})
