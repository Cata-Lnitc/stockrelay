import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import pg from 'pg'
import { PGlite } from '@electric-sql/pglite'
export type Row = Record<string, any>
type Run = (sql: string, args?: any[]) => Promise<{ rows: Row[] }>
export class Query {
  run: Run
  constructor(run: Run) {
    this.run = run
  }
  async rows(sql: string, args: any[] = []) {
    return (await this.run(sql, args)).rows
  }
  async one(sql: string, args: any[] = []): Promise<Row> {
    return (await this.rows(sql, args))[0]
  }
}
export type DB = Query & {
  tx: <T>(fn: (q: Query) => Promise<T>) => Promise<T>
  close: () => Promise<void>
  dump?: () => Promise<Blob>
}
export async function openDb(path: string, remote?: string, restore?: Blob): Promise<DB> {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8')
  if (remote) {
    const pool = new pg.Pool({ connectionString: remote, max: 8, options: '-c search_path=stockrelay' })
    try {
      const location = await pool.query('SELECT current_schema() AS name')
      if (location.rows[0]?.name !== 'stockrelay')
        throw Error('Create the dedicated stockrelay schema before starting the service')
      await pool.query(schema)
    } catch (error) {
      await pool.end()
      throw error
    }
    const q = new Query((sql, params) => pool.query(sql, params))
    const db = Object.assign(q, {
      async tx<T>(fn: (q: Query) => Promise<T>) {
        const client = await pool.connect()
        try {
          await client.query('BEGIN')
          const result = await fn(new Query((sql, args) => client.query(sql, args)))
          await client.query('COMMIT')
          return result
        } catch (e) {
          await client.query('ROLLBACK')
          throw e
        } finally {
          client.release()
        }
      },
      close: () => pool.end()
    })
    return db
  }
  const pgdb = new PGlite(
    path === ':memory:' ? 'memory://' : resolve(path),
    restore ? { loadDataDir: restore } : {}
  )
  await pgdb.waitReady
  try {
    await pgdb.exec(schema)
  } catch (error) {
    await pgdb.close()
    throw error
  }
  const q = new Query((s, a) => pgdb.query<Row>(s, a))
  const db = Object.assign(q, {
    async tx<T>(fn: (q: Query) => Promise<T>) {
      return await pgdb.transaction((tx) => fn(new Query((s, a) => tx.query<Row>(s, a))))
    },
    close: () => pgdb.close(),
    dump: () => pgdb.dumpDataDir('gzip')
  })
  return db
}
