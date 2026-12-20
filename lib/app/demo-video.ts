import videos from './catalogue-videos.json'

// A catalogue exercise's video demonstration: a YouTube video named in the catalogue pack, shown with the channel
// that made it. Built by scripts/catalogue-videos.mjs. Coach-made exercises have none (they keep their own link).
export type DemoVideo = { id: string; channel: string }
const MAP = videos as unknown as Record<string, [string, string]>

export function catalogueVideo(catalogueId: string | null | undefined): DemoVideo | null {
  const v = catalogueId ? MAP[catalogueId] : undefined
  return v ? { id: v[0], channel: v[1] } : null
}
