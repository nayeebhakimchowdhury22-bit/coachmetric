import { test } from 'node:test'
import assert from 'node:assert/strict'
import { brandStyle, brandTheme, businessIdentity, contrast, inkOn, MIN_TEXT, normHex, PHONE_SURFACES, DEEP, phoneAccent, ratioText, SURFACES } from './brand.ts'

const reads = (c: string, mode: 'light' | 'dark') => Math.min(contrast(c, SURFACES[mode].bg), contrast(c, SURFACES[mode].card))

test('contrast follows the WCAG formula', () => {
  assert.equal(contrast('#ffffff', '#000000'), 21)
  assert.equal(contrast('#777777', '#777777'), 1)
  assert.equal(ratioText(4.4999), '4.4:1')
  assert.equal(ratioText(4.5), '4.5:1')
})

test('hex input is normalised or refused', () => {
  assert.equal(normHex('#ABC'), '#aabbcc')
  assert.equal(normHex(' 1E3A8A '), '#1e3a8a')
  assert.equal(normHex('red'), null)
  assert.equal(normHex('#12345'), null)
})

test('the default green passes everywhere without changes', () => {
  const t = brandTheme('#047857')
  assert.ok(t.light.checks.every((c) => c.ok))
  assert.equal(t.light.link, '#047857')
  assert.equal(t.light.button, '#047857')
  // Dark mode keeps the app's own lighter green.
  assert.equal(t.dark.link, '#34d399')
  assert.ok(t.dark.checks.every((c) => c.ok))
  assert.equal(brandStyle({ brand_color: '#047857', dark_accent: null }), undefined)
  assert.ok(brandStyle({ brand_color: '#1e3a8a' }))
})

test('a pale brand colour keeps its button but links fall back to a darker shade', () => {
  const t = brandTheme('#facc15')
  assert.equal(t.light.button, '#facc15')
  assert.equal(t.light.onButton, '#0e1b16')
  assert.notEqual(t.light.link, '#facc15')
  assert.ok(reads(t.light.link, 'light') >= MIN_TEXT)
  assert.equal(t.light.checks[0]!.adjusted, true)
})

test('a mid grey reads with neither ink, so the button shade moves until one does', () => {
  assert.ok(inkOn('#7f7f7f').ratio < MIN_TEXT)
  const t = brandTheme('#7f7f7f')
  for (const m of [t.light, t.dark]) {
    assert.ok(contrast(m.button, m.onButton) >= MIN_TEXT, `${m.button} on ${m.onButton}`)
    assert.ok(contrast(m.link, m.onLink) >= MIN_TEXT)
  }
  assert.equal(t.light.checks[1]!.adjusted, true)
})

test('a custom dark accent is used in dark mode only, and checked too', () => {
  const t = brandTheme('#1e3a8a', '#93c5fd')
  assert.equal(t.darkSource, '#93c5fd')
  assert.equal(t.dark.link, '#93c5fd')
  assert.equal(t.light.link, '#1e3a8a')
  assert.match(t.css['--em']!, /^light-dark\(#1e3a8a, #93c5fd\)$/)
  // Without one, the brand colour is lightened for the dark page.
  const u = brandTheme('#1e3a8a')
  assert.ok(reads(u.dark.link, 'dark') >= MIN_TEXT)
})

test('bad stored values fall back to the default rather than breaking the page', () => {
  assert.equal(brandTheme('nonsense').light.button, '#047857')
  assert.equal(brandTheme('#1e3a8a', 'x').darkSource, '#1e3a8a')
})

test('clients see the business name when there is one', () => {
  assert.equal(businessIdentity({ name: 'Sam workspace', business_name: 'Carter Coaching' }), 'Carter Coaching')
  assert.equal(businessIdentity({ name: 'Sam workspace', business_name: '  ' }), 'Sam workspace')
  assert.equal(businessIdentity({ name: 'Sam workspace' }), 'Sam workspace')
})

test('the phone accent follows the coach colour and reads on every phone surface', () => {
  for (const c of ['#ec4899', '#7c3aed', '#111827', '#facc15', '#7f7f7f', '#ffffff', '#1a3775', '#dc2626']) {
    for (const m of ['light', 'dark'] as const) {
      const a = phoneAccent(m, c), s = PHONE_SURFACES[m]
      for (const on of [s.bg, s.card, a.workout]) assert.ok(contrast(a.accent, on) >= MIN_TEXT, `${c} ${m}: ${a.accent} on ${on}`)
      assert.ok(contrast(a.accent, a.onAccent) >= MIN_TEXT, `${c} ${m}: ink ${a.onAccent} on ${a.accent}`)
    }
  }
  // Pink stays pink: red leads, green trails.
  const pink = phoneAccent('dark', '#ec4899').accent
  assert.ok(parseInt(pink.slice(1, 3), 16) > parseInt(pink.slice(3, 5), 16))
  assert.match(brandTheme('#ec4899').css['--ph-acc']!, /^light-dark\(#[0-9a-f]{6}, #[0-9a-f]{6}\)$/)
})

test('the accent on the deep charcoal surface reads for any coach colour', () => {
  for (const c of ['#047857', '#1a3775', '#ec4899', '#facc15', '#111111', '#7c3aed']) {
    const css = brandTheme(c).css
    for (const d of DEEP) assert.ok(contrast(css['--ph-deep']!, d) >= MIN_TEXT, `${c} on ${d}`)
    assert.ok(contrast(css['--ph-deep']!, css['--ph-ondeep']!) >= MIN_TEXT, `${c} button`)
  }
})
