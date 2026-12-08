import { test } from '@japa/runner'
import { sql } from 'kysely'
import PG from 'pg'
import sinon from 'sinon'
import logger from '@adonisjs/core/services/logger'
import { databaseConfig } from '#config/database'
import { globalDb } from '#services/db'

test.group('db connection pool', (group) => {
  let admin: PG.Client
  let errorLog: sinon.SinonStub

  group.each.setup(async () => {
    errorLog = sinon.stub(logger, 'error')
    admin = new PG.Client(databaseConfig.test())
    await admin.connect()

    return async () => {
      await admin.end()
      errorLog.restore()
    }
  })

  test('keeps working when the database closes an idle connection', async ({ assert }) => {
    const pooled = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(globalDb)
    await admin.query('select pg_terminate_backend($1)', [pooled.rows[0].pid])

    await waitFor(() => errorLog.called)
    assert.deepEqual(errorLog.firstCall.args, [
      { code: '57P01', error: 'terminating connection due to administrator command' },
      'Database connection lost',
    ])

    const result = await sql<{ ok: number }>`select 1 as ok`.execute(globalDb)
    assert.deepEqual(result.rows, [{ ok: 1 }])
  })

  test('keeps working when the database closes a connection a request is using', async ({
    assert,
  }) => {
    const request = globalDb.transaction().execute(async (transaction) => {
      const inUse = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(transaction)
      await admin.query('select pg_terminate_backend($1)', [inUse.rows[0].pid])

      // The connection is lost between two queries of the same request
      await waitFor(() => errorLog.called)
      await sql`select 1`.execute(transaction)
    })
    await assert.rejects(() => request)

    const result = await sql<{ ok: number }>`select 1 as ok`.execute(globalDb)
    assert.deepEqual(result.rows, [{ ok: 1 }])
  })

  test('keeps working when the database closes a connection in the middle of a query', async ({
    assert,
  }) => {
    const request = globalDb.transaction().execute(async (transaction) => {
      const inUse = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(transaction)
      setTimeout(() => {
        void admin.query('select pg_terminate_backend($1)', [inUse.rows[0].pid])
      }, 100)
      await sql`select pg_sleep(10)`.execute(transaction)
    })
    await assert.rejects(() => request)

    const result = await sql<{ ok: number }>`select 1 as ok`.execute(globalDb)
    assert.deepEqual(result.rows, [{ ok: 1 }])
  })
})

async function waitFor(condition: () => boolean, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for condition')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}
