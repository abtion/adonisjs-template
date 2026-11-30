import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { createHash } from 'node:crypto'

const QUEUEDASH_ASSETS = 'https://unpkg.com/@queuedash/'

const sha256Source = (content: string) =>
  `'sha256-${createHash('sha256').update(content).digest('base64')}'`

/**
 * The adonisjs-jobs dashboard (queuedash) loads its client and styles from
 * unpkg and sets its config in an inline script. Neither carries the nonce
 * that the app-wide policy in config/shield.ts requires, so this replaces the
 * policy on the dashboard's pages. It allows queuedash's unpkg assets and the
 * exact inline scripts on the page, by hash.
 */
export default class JobsDashboardCspMiddleware {
  async handle({ response }: HttpContext, next: NextFn) {
    await next()

    const body = response.getBody()
    if (
      typeof body !== 'string' ||
      !response.getHeader('Content-Type')?.toString().includes('html')
    )
      return

    const inlineScripts = [...body.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/gi)]
      .map(([, script]) => script)
      .filter((script) => script !== '')
      .map(sha256Source)

    response.header(
      'Content-Security-Policy',
      [
        "default-src 'none'",
        `script-src ${QUEUEDASH_ASSETS} ${inlineScripts.join(' ')}`,
        `style-src ${QUEUEDASH_ASSETS} 'unsafe-inline'`,
        `font-src ${QUEUEDASH_ASSETS}`,
        "img-src 'self' data:",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
      ].join(';')
    )
  }
}
