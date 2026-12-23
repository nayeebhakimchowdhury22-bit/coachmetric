import shots from './shots.json'

// One real product screen, captured from the running app by scripts/marketing/capture.mjs (sizes and callout
// positions come from shots.json, written by the same script). `narrow` names the same page captured on a phone,
// shown on small screens so the text stays readable.
export type ShotName = keyof typeof shots
type Meta = { w: number; h: number; sizes: number[]; marks?: Record<string, number[]> }
const meta = (n: ShotName) => shots[n] as Meta
const file = (n: ShotName, s: number) => `/photos/site/${n}-${s}.webp`
const set = (n: ShotName) => meta(n).sizes.map((s) => `${file(n, s)} ${s}w`).join(', ')
export const largest = (n: ShotName) => { const m = meta(n); return { src: file(n, m.sizes[m.sizes.length - 1]!), w: m.w, h: m.h } }
export const markOf = (n: ShotName, k: string) => meta(n).marks?.[k]

export function Shot({ name, alt, sizes, narrow, narrowSizes = '100vw', eager = false }: {
  name: ShotName; alt: string; sizes: string; narrow?: ShotName; narrowSizes?: string; eager?: boolean
}) {
  const m = meta(name), n = narrow ? meta(narrow) : null
  return (
    <picture>
      {narrow && n ? <source media="(max-width: 767px)" srcSet={set(narrow)} sizes={narrowSizes} width={n.w} height={n.h} /> : null}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={file(name, m.sizes[Math.min(1, m.sizes.length - 1)]!)} srcSet={set(name)} sizes={sizes} width={m.w} height={m.h} alt={alt}
        loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} decoding="async" />
    </picture>
  )
}
