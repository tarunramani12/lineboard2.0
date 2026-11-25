import { supabase } from './supabase'
import { friendlyError } from './errors'

/** One editable row of a child table (takes, clips, fixtures, practicals). New rows get their id here, so one upsert saves everything. */
export type RowData = { id: string } & Record<string, string | number | boolean | null>

export const newId = () => crypto.randomUUID()

/**
 * Saves a child table's rows for one parent: rows that are gone are deleted, the others are written (new and changed) in one call,
 * with their order kept in `position`. `fields` lists the columns the rows carry. A blank `scene_id` is saved as no scene.
 */
export async function syncRows(table: string, parentCol: string, parentId: string, pid: string, originalIds: string[], rows: RowData[], fields: string[]) {
  const keep = new Set(rows.map((r) => r.id))
  const gone = originalIds.filter((id) => !keep.has(id))
  if (gone.length) {
    const { error } = await supabase.from(table).delete().in('id', gone)
    if (error) throw error
  }
  if (rows.length) {
    const body = rows.map((r, position) => {
      const o: Record<string, unknown> = { id: r.id, [parentCol]: parentId, project_id: pid, position }
      for (const f of fields) o[f] = f === 'scene_id' && !r[f] ? null : r[f]
      return o
    })
    const { error } = await supabase.from(table).upsert(body)
    if (error) throw error
  }
}

/** The text shown for a save that failed (a message we wrote, or a friendly version of a database error). */
export const saveError = (e: unknown) => (e instanceof Error && !('code' in e) ? e.message : friendlyError(e))
