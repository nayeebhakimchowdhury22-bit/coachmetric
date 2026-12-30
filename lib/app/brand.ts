// Brand colours (CM19). Pure, so node --test can run it and the settings page can preview live.
// Contrast follows WCAG 2.x: relative luminance and (L1 + 0.05) / (L2 + 0.05). Normal text needs 4.5:1.
// A colour that falls short is not refused: the app uses the nearest readable shade and says so.

export const DEFAULT_BRAND = '#047857'
// The app's own dark-mode green, used when the brand colour is still the default.
export const DEFAULT_DARK = '#34d399'
export const MIN_TEXT = 4.5

// The app's own surfaces (globals.css --bg and --card) and ink colours, per theme.
export const SURFACES = {
  light: { bg: '#f8f7f4', card: '#ffffff' },
  dark: { bg: '#09090b', card: '#111113' },
} as const
const LIGHT_INK = '#ffffff'
const DARK_INK = '#0e1b16'

export const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/.test(s)
export const normHex = (s: string) => {
  const t = s.trim().toLowerCase()
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(t)
  if (!m) return null
  const h = m[1]!.length === 3 ? m[1]!.split('').map((c) => c + c).join('') : m[1]!
  return `#${h}`
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
const toHex = (c: number[]) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')

export function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x! + 0.05) / (y! + 0.05)
}

// Rounded down, so a ratio shown as 4.5 really is at least 4.5.
export const ratioText = (r: number) => `${(Math.floor(r * 10) / 10).toFixed(1)}:1`

export function mix(a: string, b: string, t: number) {
  const [x, y] = [rgb(a), rgb(b)]
  return toHex(x.map((v, i) => v + (y[i]! - v) * t))
}

// The worst contrast of a colour against several backgrounds.
const worst = (c: string, against: string[]) => Math.min(...against.map((s) => contrast(c, s)))

// Moves a colour toward black or white in small steps until it reads on every background given.
export function readable(color: string, against: string[], toward: '#000000' | '#ffffff', min = MIN_TEXT) {
  if (worst(color, against) >= min) return { color, adjusted: false }
  for (let i = 1; i <= 50; i++) {
    const c = mix(color, toward, i / 50)
    if (worst(c, against) >= min) return { color: c, adjusted: true }
  }
  return { color: toward, adjusted: true }
}

// Text colour for a filled button: whichever of white or the dark ink reads better.
export function inkOn(bg: string) {
  const light = contrast(bg, LIGHT_INK), dark = contrast(bg, DARK_INK)
  return light >= dark ? { ink: LIGHT_INK, ratio: light } : { ink: DARK_INK, ratio: dark }
}

// ratio: the colour as chosen. usedRatio: the colour the app actually uses (the same one when ok).
export type Check = { label: string; ratio: number; ok: boolean; used: string; usedRatio: number; adjusted: boolean }
export type ThemeColours = { link: string; onLink: string; button: string; onButton: string; checks: Check[] }

function themeFor(mode: 'light' | 'dark', source: string): ThemeColours {
  const s = SURFACES[mode]
  const away = mode === 'light' ? '#000000' : '#ffffff'
  // Links and accent text on the page and on cards.
  const link = readable(source, [s.bg, s.card], away)
  // --em is also used as a fill (selected chips) with --onem text, so it must carry one of the inks too.
  const base = link.color
  for (let i = 1; i <= 50 && inkOn(link.color).ratio < MIN_TEXT; i++) link.color = mix(base, away, i / 50), link.adjusted = true
  // A filled button keeps the brand colour when either ink reads on it; otherwise it shifts until one does.
  let button = source, ink = inkOn(source), adjustedButton = false
  if (ink.ratio < MIN_TEXT) {
    const shifted = readable(source, [mode === 'light' ? LIGHT_INK : DARK_INK], away)
    button = shifted.color; ink = inkOn(button); adjustedButton = true
  }
  const where = mode === 'light' ? 'light' : 'dark'
  return {
    link: link.color,
    onLink: inkOn(link.color).ink,
    button,
    onButton: ink.ink,
    checks: [
      { label: `Links and highlights on the ${where} page`, ratio: worst(source, [s.bg, s.card]), ok: !link.adjusted, used: link.color,
        usedRatio: worst(link.color, [s.bg, s.card]), adjusted: link.adjusted },
      { label: `Button text in ${where} mode`, ratio: inkOn(source).ratio, ok: !adjustedButton, used: button, usedRatio: ink.ratio, adjusted: adjustedButton },
    ],
  }
}

// The client portal on phones sits on its own surfaces (app/mobile.css), with one accent for the active tab, the
// chosen day, the main action and completion marks. The accent is the coach's colour, moved only as far as it takes
// to read on the page, on a card and on the workout surface, which is itself tinted with it.
export const PHONE_SURFACES = {
  light: { bg: '#f8f7f3', card: '#ffffff', tintBase: '#ffffff', tint: 0.09 },
  dark: { bg: '#0d1012', card: '#191e21', tintBase: '#14191b', tint: 0.12 },
} as const
// Today's session header, the set dock and the rest strip (app/mobile.css --deep), light and dark theme.
export const DEEP = ['#161b1a', '#1a2022'] as const
export type PhoneAccent = { accent: string; onAccent: string; workout: string }
export function phoneAccent(mode: 'light' | 'dark', source: string): PhoneAccent {
  const s = PHONE_SURFACES[mode]
  const away = mode === 'light' ? '#000000' : '#ffffff'
  const workout = mix(s.tintBase, source, s.tint)
  let accent = readable(source, [s.bg, s.card, workout], away).color
  const base = accent
  for (let i = 1; i <= 50 && inkOn(accent).ratio < MIN_TEXT; i++) accent = mix(base, away, i / 50)
  return { accent, onAccent: inkOn(accent).ink, workout }
}

export type BrandTheme = { light: ThemeColours; dark: ThemeColours; darkSource: string; css: Record<string, string> }

// The dark accent defaults to the brand colour; readable() then lightens it for the dark page if needed.
export function brandTheme(brand: string, darkAccent?: string | null): BrandTheme {
  const b = isHex(brand) ? brand : DEFAULT_BRAND
  const d = isHex(darkAccent) ? darkAccent : b === DEFAULT_BRAND ? DEFAULT_DARK : b
  const light = themeFor('light', b)
  const dark = themeFor('dark', d)
  // The Home banner carries white text, so it uses a shade of the brand colour with room to spare.
  const hero = readable(b, ['#ffffff'], '#000000', 5.5).color
  const pl = phoneAccent('light', b), pd = phoneAccent('dark', d)
  return {
    light, dark, darkSource: d,
    css: {
      '--em': `light-dark(${light.link}, ${dark.link})`,
      '--onem': `light-dark(${light.onLink}, ${dark.onLink})`,
      '--btn': `light-dark(${light.button}, ${dark.button})`,
      '--onbtn': `light-dark(${light.onButton}, ${dark.onButton})`,
      '--hero': hero,
      '--heroink': hero,
      '--ph-acc': `light-dark(${pl.accent}, ${pd.accent})`,
      '--ph-onacc': `light-dark(${pl.onAccent}, ${pd.onAccent})`,
      // On the deep charcoal surface (today's session, the rest dock) the dark-mode accent is used in both themes.
      '--ph-deep': pd.accent,
      '--ph-ondeep': pd.onAccent,
      '--ph-work': `light-dark(${pl.workout}, ${pd.workout})`,
    },
  }
}

// Inline custom properties for a branded area, or nothing when the workspace still uses the default look.
export function brandStyle(w: { brand_color?: string | null; dark_accent?: string | null }) {
  const b = w.brand_color ?? DEFAULT_BRAND
  if (b === DEFAULT_BRAND && !w.dark_accent) return undefined
  return brandTheme(b, w.dark_accent).css
}

// The name clients see: the business name when there is one, otherwise the workspace name.
export const businessIdentity = (w: { name: string; business_name?: string | null }) => (w.business_name?.trim() || w.name)
