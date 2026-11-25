import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'

/** The Lighting and grip section: lighting diagrams, one or more per scene. The drawing is a list of shapes saved as JSON. */
export interface Diagram {
  id: string; project_id: string; scene_id: string; title: string; set_room: string; slate: string; int_ext: '' | 'int' | 'ext'; day_night: '' | 'day' | 'night'
  story_time: string; colour_temp: string; key_stop: string; contrast_ratio: string; iso: string; scale: string; north_deg: number
  status: 'draft' | 'ready' | 'shot'; shapes: Shape[]; notes: string; created_at: string; updated_at: string
}
export interface Fixture {
  id: string; diagram_id: string; project_id: string; no: string; fixture_type: string; role: string; power_w: string; place: string; height: string
  distance: string; intensity: string; gel: string; diffusion: string; modifier: string; dimmer_ch: string; position: number
}
export interface Practical { id: string; diagram_id: string; project_id: string; practical: string; bulb: string; dimmed: string; notes: string; position: number }

export const STATUS_LABEL = { draft: 'Draft', ready: 'Ready', shot: 'Shot' } as const
export const FIXTURE_ROLES = ['Key', 'Fill', 'Back', 'Kicker', 'Backlight', 'Background', 'Ambient', 'Practical boost', 'Eye light', 'Other']

/** What can be placed on the drawing. `line` kinds have two ends (x, y to x2, y2); `box` kinds have a width and height; the rest are one symbol. */
export type ShapeType = 'camera' | 'actor' | 'fresnel' | 'openface' | 'led' | 'softbox' | 'hmi' | 'tube' | 'flag' | 'diffusion' | 'bounce' | 'practical'
  | 'wall' | 'door' | 'window' | 'furniture' | 'arrow' | 'text' | 'pen'
export interface Shape { id: string; t: ShapeType; /** pen strokes: points on the drawing, colour and width */ pts?: [number, number][]; c?: string; sw?: number; x: number; y: number; x2?: number; y2?: number; w?: number; h?: number; r?: number; label?: string; n?: number }

export const SHAPES: { t: ShapeType; label: string; kind: 'symbol' | 'line' | 'box' | 'text'; group: 'Film' | 'Lights' | 'Grip' | 'Set' }[] = [
  { t: 'camera', label: 'Camera', kind: 'symbol', group: 'Film' },
  { t: 'actor', label: 'Actor', kind: 'symbol', group: 'Film' },
  { t: 'fresnel', label: 'Fresnel', kind: 'symbol', group: 'Lights' },
  { t: 'openface', label: 'Open face', kind: 'symbol', group: 'Lights' },
  { t: 'led', label: 'LED panel', kind: 'symbol', group: 'Lights' },
  { t: 'softbox', label: 'Softbox', kind: 'symbol', group: 'Lights' },
  { t: 'hmi', label: 'HMI', kind: 'symbol', group: 'Lights' },
  { t: 'tube', label: 'Tube', kind: 'line', group: 'Lights' },
  { t: 'practical', label: 'Practical', kind: 'symbol', group: 'Lights' },
  { t: 'flag', label: 'Flag', kind: 'line', group: 'Grip' },
  { t: 'diffusion', label: 'Diffusion', kind: 'line', group: 'Grip' },
  { t: 'bounce', label: 'Bounce', kind: 'line', group: 'Grip' },
  { t: 'wall', label: 'Wall', kind: 'line', group: 'Set' },
  { t: 'door', label: 'Door', kind: 'line', group: 'Set' },
  { t: 'window', label: 'Window', kind: 'line', group: 'Set' },
  { t: 'furniture', label: 'Furniture', kind: 'box', group: 'Set' },
  { t: 'arrow', label: 'Arrow', kind: 'line', group: 'Set' },
  { t: 'text', label: 'Text', kind: 'text', group: 'Set' },
]
/** Lights that carry a number matching a row in the fixture key. */
export const NUMBERED: ShapeType[] = ['fresnel', 'openface', 'led', 'softbox', 'hmi', 'tube', 'practical']
export const shapeInfo = (t: ShapeType) => SHAPES.find((s) => s.t === t)!
export const nextFixtureNo = (shapes: Shape[]) => Math.max(0, ...shapes.map((s) => s.n ?? 0)) + 1

export interface LightingData { diagrams: Diagram[]; fixtures: Map<string, Fixture[]>; practicals: Map<string, Practical[]> }
export function useLighting(pid: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['lighting', pid],
    enabled: Boolean(pid) && enabled,
    refetchInterval: 30_000,
    queryFn: async (): Promise<LightingData> => {
      const [d, f, p] = await Promise.all([
        supabase.from('lighting_diagrams').select('*').eq('project_id', pid!),
        supabase.from('lighting_fixtures').select('*').eq('project_id', pid!),
        supabase.from('lighting_practicals').select('*').eq('project_id', pid!),
      ])
      if (d.error) throw d.error
      if (f.error) throw f.error
      if (p.error) throw p.error
      const diagrams = (d.data as Diagram[]).sort((a, b) => a.created_at.localeCompare(b.created_at))
      const fixtures = new Map<string, Fixture[]>(), practicals = new Map<string, Practical[]>()
      for (const x of (f.data as Fixture[]).sort((a, b) => a.position - b.position)) fixtures.set(x.diagram_id, [...(fixtures.get(x.diagram_id) ?? []), x])
      for (const x of (p.data as Practical[]).sort((a, b) => a.position - b.position)) practicals.set(x.diagram_id, [...(practicals.get(x.diagram_id) ?? []), x])
      return { diagrams, fixtures, practicals }
    },
  })
}
export const diagramsForScene = (d: LightingData | undefined, sceneId: string) => (d?.diagrams ?? []).filter((x) => x.scene_id === sceneId)
