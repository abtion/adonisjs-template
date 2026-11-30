import JobsDashboardCspMiddleware from '#middleware/jobs_dashboard_csp_middleware'
import testUtils from '@adonisjs/core/services/test_utils'
import { test } from '@japa/runner'
import { createHash } from 'node:crypto'

const APP_POLICY = "default-src 'none';script-src 'strict-dynamic' 'nonce-abc'"

test.group('Jobs dashboard CSP middleware', () => {
  test('allows the dashboard assets and its inline script on HTML pages', async ({ assert }) => {
    const middleware = new JobsDashboardCspMiddleware()
    const ctx = await testUtils.createHttpContext()
    ctx.response.header('Content-Security-Policy', APP_POLICY)
    const inlineScript = "window.__INITIAL_STATE__ = { apiUrl: '/jobs/trpc' }"

    await middleware.handle(ctx, async () => {
      ctx.response.header('Content-Type', 'text/html')
      ctx.response.send(`<html><script>${inlineScript}</script></html>`)
    })

    const hash = createHash('sha256').update(inlineScript).digest('base64')
    const policy = String(ctx.response.getHeader('Content-Security-Policy'))
    assert.include(policy, `script-src https://unpkg.com/@queuedash/ 'sha256-${hash}'`)
    assert.include(policy, 'font-src https://unpkg.com/@queuedash/')
    assert.notInclude(policy, 'strict-dynamic')
  })

  test('hashes inline scripts in any tag case and skips external scripts', async ({ assert }) => {
    const middleware = new JobsDashboardCspMiddleware()
    const ctx = await testUtils.createHttpContext()
    const inlineScript = 'window.x = 1'

    await middleware.handle(ctx, async () => {
      ctx.response.header('Content-Type', 'text/html')
      ctx.response.send(
        `<SCRIPT>${inlineScript}</SCRIPT ><script type="module" src="https://unpkg.com/@queuedash/client/dist/main.mjs"></script>`
      )
    })

    const hash = createHash('sha256').update(inlineScript).digest('base64')
    const policy = String(ctx.response.getHeader('Content-Security-Policy'))
    assert.include(policy, `script-src https://unpkg.com/@queuedash/ 'sha256-${hash}';`)
  })

  test('keeps the app policy on API responses', async ({ assert }) => {
    const middleware = new JobsDashboardCspMiddleware()
    const ctx = await testUtils.createHttpContext()
    ctx.response.header('Content-Security-Policy', APP_POLICY)

    await middleware.handle(ctx, async () => {
      ctx.response.header('Content-Type', 'application/json')
      ctx.response.send('{"result":{"data":[]}}')
    })

    assert.equal(ctx.response.getHeader('Content-Security-Policy'), APP_POLICY)
  })
})
