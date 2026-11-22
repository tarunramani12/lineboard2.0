import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'

export const FILE_BUCKET = 'project-files'
export const MAX_FILE_BYTES = 25 * 1024 * 1024

export interface ProjectFile { id: string; project_id: string; folder: string; name: string; path: string; size: number; mime: string; uploaded_by: string | null; created_at: string }

export function useProjectFiles(pid: string | undefined) {
  return useQuery({
    queryKey: ['files', pid], enabled: Boolean(pid), refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('project_files').select('*').eq('project_id', pid!).order('created_at', { ascending: false })
      if (error) throw error
      return data as ProjectFile[]
    },
  })
}

/** A storage-safe copy of a file name (the real name is kept in the table). */
export const safeFileName = (n: string) => n.normalize('NFKD').replace(/[^\w.\-]+/g, '_').replace(/^_+|_+$/g, '').slice(-80) || 'file'

export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1048576).toFixed(bytes < 10 * 1048576 ? 1 : 0)} MB`
}

/** A short word for what kind of file it is, from its name. */
export function kindOf(name: string, mime: string): string {
  const ext = (name.split('.').pop() ?? '').toLowerCase()
  if (mime.startsWith('image/')) return 'Picture'
  if (mime.startsWith('video/')) return 'Video'
  if (mime.startsWith('audio/')) return 'Audio'
  if (ext === 'pdf') return 'PDF'
  if (['doc', 'docx', 'pages', 'txt', 'rtf', 'md'].includes(ext)) return 'Document'
  if (['xls', 'xlsx', 'csv', 'numbers'].includes(ext)) return 'Sheet'
  if (['ppt', 'pptx', 'key'].includes(ext)) return 'Slides'
  if (['zip', 'rar', '7z'].includes(ext)) return 'Archive'
  return ext ? ext.toUpperCase() : 'File'
}

export async function downloadFile(f: ProjectFile) {
  const { data, error } = await supabase.storage.from(FILE_BUCKET).createSignedUrl(f.path, 120, { download: f.name })
  if (error || !data) throw error ?? new Error('The file could not be opened.')
  const a = document.createElement('a'); a.href = data.signedUrl; a.download = f.name; document.body.appendChild(a); a.click(); a.remove()
}

/** Delete every file of a project from storage (used when the project is deleted). */
export async function removeFilesFolder(pid: string): Promise<void> {
  const { data } = await supabase.storage.from(FILE_BUCKET).list(pid, { limit: 1000 })
  const names = (data ?? []).filter((x) => x.id).map((x) => `${pid}/${x.name}`)
  if (names.length) await supabase.storage.from(FILE_BUCKET).remove(names)
}
