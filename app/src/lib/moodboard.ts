import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'

/** The Mood board: boards with a title, notes, pictures and the scenes they belong to. Direction owns it (the database enforces who edits). */
export interface Board {
  id: string; project_id: string; title: string; notes: string; all_scenes: boolean; position: number; created_at: string; updated_at: string
}
export interface BoardImage { id: string; board_id: string; project_id: string; image_path: string; caption: string; position: number; bytes: number }

export function useMoodBoards(pid: string | undefined) {
  return useQuery({
    queryKey: ['moodboards', pid],
    enabled: Boolean(pid),
    refetchInterval: 30_000,
    queryFn: async () => {
      const [b, i, s] = await Promise.all([
        supabase.from('mood_boards').select('*').eq('project_id', pid!).order('position').order('created_at'),
        supabase.from('mood_board_images').select('*').eq('project_id', pid!).order('position').order('created_at'),
        supabase.from('mood_board_scenes').select('board_id,scene_id').eq('project_id', pid!),
      ])
      for (const x of [b, i, s]) if (x.error) throw x.error
      const images = new Map<string, BoardImage[]>()
      for (const x of i.data as BoardImage[]) images.set(x.board_id, [...(images.get(x.board_id) ?? []), x])
      const links = new Map<string, string[]>()
      for (const x of s.data as { board_id: string; scene_id: string }[]) links.set(x.board_id, [...(links.get(x.board_id) ?? []), x.scene_id])
      return { boards: b.data as Board[], images, links }
    },
  })
}

/** Does this board belong to the scene? (a board marked All scenes belongs to every scene) */
export const boardHasScene = (b: Board, links: Map<string, string[]>, sceneId: string) => b.all_scenes || (links.get(b.id) ?? []).includes(sceneId)

export const boardScenesText = (b: Board, links: Map<string, string[]>) => {
  const n = (links.get(b.id) ?? []).length
  return b.all_scenes ? 'All scenes' : n === 0 ? '' : n === 1 ? '1 scene' : `${n} scenes`
}
