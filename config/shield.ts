import app from '@adonisjs/core/services/app'
import { defineConfig } from '@adonisjs/shield'

const shieldConfig = defineConfig({
  /**
   * Configure CSP policies for your app. Refer documentation
   * to learn more
   */
  csp: {
    enabled: true,
    directives: {
      defaultSrc: ["'none'"],
      scriptSrc: ["'strict-dynamic'", '@nonce'],
      // Vite cannot nonce the style tags it injects during dev,
      // so nonces are only enforced in production builds
      styleSrc: app.inDev ? ["'self'", "'unsafe-inline'"] : ["'self'", '@nonce'],
      imgSrc: ["'self'", 'data:'],
      fontSrc: ["'self'"],
      // @viteHmrUrl allows the HMR websocket during dev (empty in production)
      connectSrc: ["'self'", '@viteHmrUrl'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
    },
    reportOnly: false,
  },

  /**
   * Configure CSRF protection options. Refer documentation
   * to learn more
   */
  csrf: {
    enabled: true,
    exceptRoutes: (ctx) => {
      // The adonisjs-jobs UI uses queuedash, which has no notion of AdonisJS CSRF
      // https://github.com/alexbudure/queuedash
      // Only JSON requests are exempt: browsers send credentials with cross-site form
      // posts, but a cross-site JSON request needs a CORS preflight, which config/cors.ts denies.
      return ctx.route?.pattern === '/jobs/trpc/*' && ctx.request.is(['json']) === 'json'
    },
    enableXsrfCookie: true,
    methods: ['POST', 'PUT', 'PATCH', 'DELETE'],
  },

  /**
   * Control how your website should be embedded inside
   * iFrames
   */
  xFrame: {
    enabled: true,
    action: 'DENY',
  },

  /**
   * Force browser to always use HTTPS
   */
  hsts: {
    enabled: true,
    maxAge: '180 days',
  },

  /**
   * Disable browsers from sniffing the content type of a
   * response and always rely on the "content-type" header.
   */
  contentTypeSniffing: {
    enabled: true,
  },
})

export default shieldConfig
