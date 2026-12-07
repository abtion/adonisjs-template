import { test } from '@japa/runner'
import env from '#start/env'

const user = env.get('JOBS_UI_USER')!
const password = env.get('JOBS_UI_PASSWORD')!

test.group('Jobs API', () => {
  test('accepts JSON requests without a CSRF token', async ({ client }) => {
    const response = await client
      .post('/jobs/trpc/queue.pause')
      .basicAuth(user, password)
      .json({ queueName: 'unknown' })

    // Past CSRF protection: queuedash itself answers that the queue doesn't exist
    response.assertStatus(404)
  })

  test('rejects form posts without a CSRF token', async ({ client }) => {
    const response = await client
      .post('/jobs/trpc/queue.pause')
      .redirects(0)
      .basicAuth(user, password)
      .form({ queueName: 'unknown' })

    // Shield's CSRF failure response: redirect back instead of reaching queuedash
    response.assertStatus(302)
    response.assertHeader('location', '/')
  })
})
