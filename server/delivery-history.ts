import type { Context } from './core.ts'
import { rules } from './workflow.ts'

// The archive is limited to confirmed deliveries this actor could also inspect in Tasks.
// No financial or contact fields are selected, even for a team lead.
export async function recentDelivery(c: Context, member: string, markerOnly = false) {
  const { q, user: u } = c
  if (!u.perms.includes('delivery.assign')) return []
  const fields = markerOnly
    ? 'd.id, d.rev'
    : 'd.id, d.rev, d.completed_at AS finished, d.state, d.actual AS stock, d.actual_extras AS other, a.name AS operator'
  return q.rows(
    `SELECT ${fields} FROM deliveries d
     JOIN staff a ON a.team=d.team AND a.id=d.owner_id
     WHERE d.team=$1 AND d.member=$2 AND d.completed_at IS NOT NULL
       AND ($3::boolean OR (d.owner_id=$4 AND d.owner_valid) OR (d.creator=$4 AND d.creator_valid))
     ORDER BY d.completed_at DESC,d.id DESC LIMIT $5`,
    [u.team, member, u.owner, u.id, markerOnly ? 1 : rules.historyLength]
  )
}
export function latestDelivery(rows: { [k: string]: any }[]) {
  return rows.length ? rows[0].id + '/' + rows[0].rev : ''
}
