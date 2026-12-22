import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline/promises'
import { mkdir, readFile } from 'node:fs/promises'
import { z } from 'zod'
import { json, mobile, nameText, uid } from './core.ts'
import { openDb } from './db.ts'
import type { DB } from './db.ts'
import { validateSettings } from './policy.ts'
import { buildServer } from './http.ts'
import { companyServices } from './providers.ts'
import type { Services } from './providers.ts'
import { rules } from './workflow.ts'
import { dispatchTasks } from './alerts.ts'
import { dispatch } from './subscriptions.ts'
import { tick } from './roster.ts'

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url))

async function createWorkspace(db: DB, local: boolean) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('Interactive terminal required')
  const settings = validateSettings(JSON.parse(await readFile(path('./defaults.json'), 'utf8')))
  const io = createInterface({ input: process.stdin, output: process.stdout })
  try {
    if (local) console.log('Local only. Invent an alias and a private 11-digit login ID. No messages are sent.')
    const team = z.string().regex(/^[a-zA-Z0-9_-]{2,32}$/).parse((await io.question('Workspace ID (2–32 characters)  ')).trim())
    const name = nameText.parse(await io.question('Workspace label  '))
    const label = nameText.parse(await io.question('Owner display label  '))
    const phone = mobile.parse(await io.question(local ? 'Login ID (11 digits beginning with 1)  ' : 'Owner mobile number  '))
    const actor = uid()
    await db.tx(async q => {
      await q.run('INSERT INTO teams(id,name,config,areas) VALUES($1,$2,$3,$4)',
        [team, name, json(settings), json(rules.areas)])
      await q.run('INSERT INTO staff(team,id,name,phone,role,owner,sandbox) VALUES($1,$2,$3,$4,$5,true,$6)',
        [team, actor, label, phone, settings.rolesDefault, local])
      await q.run('INSERT INTO config_history(team,rev,actor,config) VALUES($1,1,$2,$3)',
        [team, actor, json(settings)])
    })
    console.log('Workspace created with an empty catalog. Start the server to sign in.')
  } finally {
    io.close()
  }
}

function schedule(db: DB, services: Services) {
  let active: Promise<void> | undefined
  const poll = () => {
    if (active) return
    active = (async () => {
      await tick(db)
      if (services.taskWx) await dispatchTasks(db, services.taskWx)
      if (services.wx) await dispatch(db, services.wx)
    })().catch(() => console.error('Notification processing failed. Check your provider configuration.'))
      .finally(() => { active = undefined })
  }
  const timer = setInterval(poll, rules.messageQueueSeconds * 1000)
  poll()
  return async () => { clearInterval(timer); await active }
}

async function main() {
  const env = process.env
  const init = process.argv.includes('--init')
  const local = z.enum(['local', 'postgres']).parse(env.SR_MODE ?? 'local') === 'local'
  const port = z.coerce.number().int().min(1024).max(65535).parse(env.SR_PORT ?? 4310)
  const url = local ? undefined : z.string().regex(/^postgres(?:ql)?:\/\//).parse(env.SR_DATABASE_URL)
  const services: Services = local || init ? {} : companyServices(env)
  const dir = path('../.local/database')
  if (local) await mkdir(path('../.local/'), { recursive: true, mode: 0o700 })
  const db = await openDb(dir, url)
  try {
    if (!local && await db.one('SELECT 1 FROM staff WHERE sandbox LIMIT 1'))
      throw Error('Local workspaces cannot be served in postgres mode')
    if (init) {
      await createWorkspace(db, local)
      await db.close()
      return
    }
    if (!(await db.one('SELECT 1 FROM teams LIMIT 1'))) {
      console.error('No workspace yet. Run npm run init:team before starting the API.')
      process.exitCode = 1
      await db.close()
      return
    }
    const server = buildServer(db, local, path('../dist/build/h5/'), services)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, '127.0.0.1', resolve)
    })
    console.log('StockRelay is listening on loopback port ' + port)
    const stopNotifications = schedule(db, services)
    let closing = false
    const stop = async () => {
      if (closing) return
      closing = true
      await Promise.all([new Promise<void>(resolve => server.close(() => resolve())), stopNotifications()])
      await db.close()
    }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  } catch (err) {
    await db.close()
    throw err
  }
}

main().catch((err) => {
  // Never forward provider payloads, credentials or end-user identifiers to logs.
  console.error(err instanceof z.ZodError
    ? 'Invalid input. Check the workspace ID, labels, login ID or environment variables.'
    : err?.code === '23505' ? 'This workspace already exists. Choose a different ID.'
    : 'Could not start StockRelay. Check the database, port, environment and terminal.')
  process.exitCode = 1
})
