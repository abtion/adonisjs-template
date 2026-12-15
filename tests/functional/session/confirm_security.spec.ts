import { test } from '@japa/runner'
import { withGlobalTransaction } from '#services/db'
import { createUser } from '#tests/support/factories/user'
import hash from '@adonisjs/core/services/hash'
import app from '@adonisjs/core/services/app'
import WebauthnService from '#services/webauthn'
import Sinon from 'sinon'
import { SECURITY_CONFIRMATION_CHALLENGE_KEY } from '#controllers/session/confirm_security_controller'
import { createWebauthnCredential } from '#tests/support/factories/webauthn_credential'
import { type VerifiedAuthenticationResponse } from '@simplewebauthn/server'

test.group('Session Confirm Security', (group) => {
  group.each.setup(() => withGlobalTransaction())

  test('store throws error when webauthn assertion is provided without challenge in session', async ({
    client,
  }) => {
    const user = await createUser()

    const response = await client
      .post('/session/confirm-security')
      .json({
        assertion: {
          id: 'test-credential-id',
          rawId: 'test-raw-id',
          type: 'public-key',
          response: {
            clientDataJSON: 'test',
            authenticatorData: 'test',
            signature: 'test',
          },
        },
      })
      .withCsrfToken()
      .loginAs(user)

    response.assertStatus(422)
    response.assertBodyContains({ message: 'errors.missingAuthenticationPayload' })
  })

  test('store throws error when password is incorrect', async ({ client }) => {
    const user = await createUser({
      password: await hash.make('correct-password'),
    })

    const response = await client
      .post('/session/confirm-security')
      .json({ password: 'wrong-password' })
      .withCsrfToken()
      .loginAs(user)

    response.assertStatus(422)
    response.assertBodyContains({ message: 'errors.verificationFailed' })
  })

  test('store throws validation error when neither password nor assertion is provided', async ({
    client,
  }) => {
    const user = await createUser()

    const response = await client
      .post('/session/confirm-security')
      .json({})
      .accept('application/json')
      .withCsrfToken()
      .loginAs(user)

    response.assertStatus(422)
  })

  test("store rejects a webauthn assertion made with another user's credential", async ({
    client,
  }) => {
    const attacker = await createUser({ email: 'attacker@example.com' })
    const victim = await createUser({ email: 'victim@example.com' })
    const attackerCredential = await createWebauthnCredential({ userId: attacker.id })

    app.container.swap(WebauthnService, () => {
      const service = new WebauthnService()
      Sinon.stub(service.webauthnServer, 'verifyAuthenticationResponse').resolves({
        verified: true,
        authenticationInfo: { newCounter: 1 },
      } as unknown as VerifiedAuthenticationResponse)
      return service
    })

    const response = await client
      .post('/session/confirm-security')
      .withSession({
        [SECURITY_CONFIRMATION_CHALLENGE_KEY]: 'testing-123',
      })
      .json({
        assertion: {
          id: attackerCredential.credentialId,
          rawId: 'test-raw-id',
          type: 'public-key',
          response: {
            clientDataJSON: 'test',
            authenticatorData: 'test',
            signature: 'test',
          },
        },
      })
      .withCsrfToken()
      .loginAs(victim)

    response.assertStatus(422)
    response.assertBodyContains({ message: 'errors.fallbackError' })

    app.container.restore(WebauthnService)
  })
})
