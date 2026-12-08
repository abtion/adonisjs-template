import { CamelCasePlugin, Kysely, PostgresDialect, sql } from 'kysely'
import PG from 'pg'
import { type DB } from '#database/types'
import env from '#start/env'
import { databaseConfig } from '#config/database'
import logger from '@adonisjs/core/services/logger'
import { type KyselyPlugin } from 'kysely'
import { type PluginTransformQueryArgs } from 'kysely'
import { type RootOperationNode } from 'kysely'
import { type PluginTransformResultArgs } from 'kysely'
import { type QueryResult } from 'kysely'

const pool = new PG.Pool(databaseConfig[env.get('NODE_ENV') as keyof typeof databaseConfig]())

// node-postgres reports a lost connection as an 'error' event: on the client
// itself, and for an idle connection on the pool as well. Without a listener
// Node treats that as unhandled and exits the process, so a database restart
// or failover would take the app down. The pool discards the connection by
// itself; a request using it gets the error from its next query.
pool.on('connect', (client) => {
  client.on('error', (error: Error & { code?: string }) => {
    logger.error({ code: error.code, error: error.message }, 'Database connection lost')
  })
})
// Already logged by the client listener above
pool.on('error', () => {})

const dialect = new PostgresDialect({ pool })

class PostgresEnumArrayPlugin implements KyselyPlugin {
  private columnNames: string[]

  constructor(columnNames: string[]) {
    this.columnNames = columnNames
  }

  // This plugin only transforms results, not queries.
  transformQuery(args: PluginTransformQueryArgs): RootOperationNode {
    return args.node
  }

  async transformResult(args: PluginTransformResultArgs): Promise<QueryResult<any>> {
    if (!args.result.rows || args.result.rows.length === 0) return args.result

    const transformedRows = args.result.rows.map((row) => this.convertRow(row))
    return { ...args.result, rows: transformedRows }
  }

  convertRow(row: Record<string, any>) {
    const newRow: Record<string, any> = { ...row }

    for (const key of Object.keys(newRow)) {
      if (!this.columnNames.includes(key)) continue

      const value = newRow[key]

      /* v8 ignore start */
      if (value === null) continue
      if (typeof value !== 'string') throw new Error(`Could not convert row ${key}`)
      if (!value.startsWith('{') || !value.endsWith('}'))
        throw new Error(`Could not convert row ${key}`)
      /* v8 ignore end */

      newRow[key] = value.slice(1, -1).split(',').filter(Boolean)
    }
    return newRow
  }
}

export const globalDb = new Kysely<DB>({
  dialect,
  plugins: [new CamelCasePlugin(), new PostgresEnumArrayPlugin(['transports'])],
})

let globalTransaction: Kysely<DB> | null = null

export const db = () => {
  if (globalTransaction) return globalTransaction

  return globalDb
}

class Rollback extends Error {}

export const withGlobalTransaction = () => {
  let rollback: () => void
  return new Promise<() => void>((resolveCleanup) => {
    globalDb
      .transaction()
      .execute((transaction) => {
        globalTransaction = new Proxy(transaction, {
          get: (target, prop) => {
            // To prevent transactions in source code from failing,
            // emulate transaction functionality with save points.
            //
            // Based on this example:
            // https://github.com/kysely-org/kysely/issues/255#issuecomment-1616684003
            /* v8 ignore start */
            if (prop === 'transaction') {
              return () => ({
                execute: async (cb: (kyselyTx: Kysely<DB>) => Promise<Kysely<DB>>) => {
                  await sql`SAVEPOINT test;`.execute(transaction)

                  return cb(transaction).catch(async () => {
                    // on explicit reject, rollback to savepoint
                    sql`ROLLBACK TO SAVEPOINT test;`.execute(transaction)
                  })
                },
              })
            }
            /* v8 ignore end */

            // @ts-expect-error Property access, keys not inferred
            const attr = target[prop]
            return typeof attr === 'function' ? attr.bind(target) : attr
          },
        })

        return new Promise((_res, rej) => {
          rollback = () => {
            globalTransaction = null
            rej(new Rollback())
          }
          resolveCleanup(rollback)
        })
      })
      .catch((error) => {
        /* v8 ignore start */
        if (!(error instanceof Rollback)) {
          throw error
        }
        /* v8 ignore end */
      })
  })
}
