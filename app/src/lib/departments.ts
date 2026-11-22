import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'

export type DepartmentAccess = 'read' | 'write'
export interface Department {
  id: string; name: string; is_acting: boolean; hod_role: string | null; heads: string[]
  mine: { is_hod: boolean; access: DepartmentAccess } | null
  request: { id: string; asked: DepartmentAccess } | null
}
export interface DepartmentRequest {
  id: string; team_id: string; team_name: string; member_id: string; asked: DepartmentAccess; created_at: string; name: string; has: DepartmentAccess | null
}
export interface DraftViewer { member_id: string; project_id: string }

/** The words for what a person holds in a department. */
export const accessWords = (a: DepartmentAccess | null | undefined) => (a === 'write' ? 'Read, Write' : a === 'read' ? 'Read' : 'No access')

/** Every department of the project: who heads it, what the signed-in person holds in it, and any request of theirs that waits. */
export function useDepartments(pid: string | undefined) {
  return useQuery({
    queryKey: ['departments', pid],
    enabled: Boolean(pid),
    refetchInterval: 30_000,
    staleTime: 0,   // always ask again on opening: heads and requests change while someone is away
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_departments', { pid })
      if (error) return [] as Department[]   // the function does not exist yet
      return (data ?? []) as Department[]
    },
  })
}

/** Requests for a department that the signed-in person may decide (their own departments, or every one for the owner and admins). */
export function useDepartmentRequests(pid: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['department-requests', pid],
    enabled: Boolean(pid) && enabled,
    refetchInterval: 20_000,
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_department_requests', { pid })
      if (error) return [] as DepartmentRequest[]
      return (data ?? []) as DepartmentRequest[]
    },
  })
}

export function useDraftViewers(pid: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['draft-viewers', pid],
    enabled: Boolean(pid) && enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from('schedule_draft_viewers').select('member_id, project_id').eq('project_id', pid!)
      if (error) return [] as DraftViewer[]
      return data as DraftViewer[]
    },
  })
}
