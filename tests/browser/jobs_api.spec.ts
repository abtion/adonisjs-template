import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from '@japa/runner'
import { expect, type Browser } from '@playwright/test'
import env from '#start/env'

const origin = `http://${env.get('HOST')}:${env.get('PORT')}`
const pauseUrl = `${origin}/jobs/trpc/queue.pause`

// A site on another origin that the browser visits while it holds the jobs credentials
const otherSitePage = `<!doctype html>
<form method="post" action="${pauseUrl}">
  <input name="queueName" value="unknown">
  <button>Send</button>
</form>`

test.group('Jobs API in a browser', (group) => {
  let otherSite: Server
  let otherSiteOrigin: string

  group.setup(async () => {
    otherSite = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' }).end(otherSitePage)
    })
    await new Promise<void>((resolve) => otherSite.listen(0, '127.0.0.1', resolve))
    otherSiteOrigin = `http://127.0.0.1:${(otherSite.address() as AddressInfo).port}`

    return () =>
      new Promise<void>((resolve) => {
        otherSite.close(() => resolve())
        otherSite.closeAllConnections()
      })
  })

  async function signedInContext(browser: Browser) {
    return browser.newContext({
      httpCredentials: {
        username: env.get('JOBS_UI_USER')!,
        password: env.get('JOBS_UI_PASSWORD')!,
        origin,
      },
    })
  }

  test('takes JSON from the dashboard origin', async ({ browser }) => {
    const context = await signedInContext(browser)
    const page = await context.newPage()
    await page.goto(`${origin}/jobs`)

    const status = await page.evaluate(`
      fetch('/jobs/trpc/queue.pause', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ queueName: 'unknown' }),
      }).then((response) => response.status)`)

    // The 404 comes from queuedash (there is no queue named 'unknown'), so the request got past CSRF
    expect(status).toBe(404)
    await context.close()
  })

  test('refuses a form posted from another origin', async ({ browser }) => {
    const context = await signedInContext(browser)
    const page = await context.newPage()
    await page.goto(otherSiteOrigin)

    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url() === pauseUrl && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Send' }).click(),
    ])

    // Shield's CSRF failure response: redirect back instead of reaching queuedash
    expect(response.status()).toBe(302)
    await context.close()
  })

  test('blocks JSON sent from another origin', async ({ browser }) => {
    const context = await signedInContext(browser)
    const page = await context.newPage()
    const answeredPosts: string[] = []
    page.on('response', (response) => {
      if (response.request().method() === 'POST') answeredPosts.push(response.url())
    })
    await page.goto(otherSiteOrigin)

    const outcome = await page.evaluate(`
      fetch('${pauseUrl}', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ queueName: 'unknown' }),
        credentials: 'include',
      }).then(() => 'sent', () => 'blocked')`)

    // config/cors.ts allows no other origin, so the preflight fails and the POST is never sent
    expect(outcome).toBe('blocked')
    expect(answeredPosts).toEqual([])
    await context.close()
  })
})
