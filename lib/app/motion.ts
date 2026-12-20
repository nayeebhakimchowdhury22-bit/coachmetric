// Exercise animation library: import mapping, the player frame document and the message protocol
// between the page and the sandboxed frame. Plain module (no React, no server imports) so it is unit-tested.
import { MUSCLES, EQUIPMENT } from './exercises.ts'

export const CATALOGUE_ID = /^cm_[0-9a-f]{16}$/
export type Muscle = (typeof MUSCLES)[number]
export type Equip = (typeof EQUIPMENT)[number]

// ---------- catalogue import (exercises.json) ----------
export type CatalogueImportRow = {
  exercise_id: string; name: string; category: string | null; level: string | null; target: string | null
  muscle_group: Muscle; equipment: Equip; equipment_detail: string | null; flag: string | null
}

const LEVELS = new Set(['Beginner', 'Intermediate', 'Advanced', 'Unrated'])
const BY_TARGET: Record<string, Muscle> = {
  quads: 'legs', glutes: 'legs', hamstrings: 'legs', calves: 'legs', 'lower body': 'legs', adductors: 'legs', abductors: 'legs', 'hip flexors': 'legs',
  chest: 'chest', shoulders: 'shoulders', traps: 'shoulders', neck: 'shoulders',
  triceps: 'triceps', biceps: 'biceps', forearms: 'biceps',
  lats: 'back', 'middle back': 'back', 'lower back': 'back', rhomboids: 'back', back: 'back',
  core: 'core', 'cardiovascular system': 'cardio',
}
const BY_CATEGORY: Record<string, Muscle> = {
  cardio: 'cardio', 'speed & agility': 'cardio', mobility: 'mobility', yoga: 'mobility', pilates: 'mobility', balance: 'mobility', core: 'core',
}

// The app's coarse muscle group: the category when it says it (cardio, mobility, core), else the first target that maps.
// "Full Body" and "Upper Body" are skipped in favour of a more specific target; with none left it is core.
export function muscleFor(category: string, target: string): Muscle {
  const c = BY_CATEGORY[category.trim().toLowerCase()]
  if (c) return c
  for (const t of target.split(',').map((x) => x.trim().toLowerCase())) if (BY_TARGET[t]) return BY_TARGET[t]
  return 'core'
}

// The app's coarse equipment list. The catalogue's own wording is kept alongside as equipment_detail.
export function equipmentFor(main: string): Equip {
  const e = main.trim().toLowerCase()
  if (e === 'bodyweight' || /pull-?up bar|parallettes|dip (bar|station)|^dip bars|^wall$|^chair$|^bench|^mat$|monkey bars/.test(e)) return 'bodyweight'
  if (e === 'barbell' || e === 'ez bar' || e === 'axle bar' || e === 'landmine') return 'barbell'
  if (e === 'dumbbell') return 'dumbbell'
  if (e === 'kettlebell') return 'kettlebell'
  if (e.startsWith('cable')) return 'cable'
  if (/machine|treadmill|elliptical|bike|rower|erg|cardio equipment/.test(e)) return 'machine'
  return 'other'
}

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

// One exercises.json entry, or null if it can't be used. YouTube fields are deliberately ignored:
// demonstrations play inside the app only.
export function catalogueRow(raw: unknown): CatalogueImportRow | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const id = typeof o.exercise_id === 'string' ? o.exercise_id : ''
  const name = text(o.name, 61)
  if (!CATALOGUE_ID.test(id) || !name || name.length > 60) return null
  const category = text(o.category, 40)
  const target = text(o.target, 160)
  const main = text(o.main_equipment, 60) ?? text(o.equipment, 60)
  const level = typeof o.level === 'string' && LEVELS.has(o.level) ? o.level : null
  return {
    exercise_id: id, name, category, level, target,
    muscle_group: muscleFor(category ?? '', target ?? ''), equipment: equipmentFor(main ?? ''),
    equipment_detail: main, flag: text(o.review, 40),
  }
}

// ---------- motion manifest (manifest.json) ----------
export type ManifestRow = { exercise_id: string; status: string; profile: string | null; gear: string | null; muscle: string | null; cue: string | null; asset: string | null }

export function manifestRow(raw: unknown): ManifestRow | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.exercise_id !== 'string') return null
  const s = (k: string) => (typeof o[k] === 'string' ? (o[k] as string) : null)
  return { exercise_id: o.exercise_id, status: s('status') ?? '', profile: s('profile'), gear: s('gear'), muscle: s('muscle'), cue: s('cue'), asset: s('asset') }
}

// Which uploaded JSON file is which: a catalogue entry has main_equipment or level; a manifest entry has profile.
export function kindOf(data: unknown): 'catalogue' | 'manifest' | null {
  if (!Array.isArray(data) || !data.length || typeof data[0] !== 'object' || !data[0]) return null
  const first = data[0] as Record<string, unknown>
  if ('profile' in first) return 'manifest'
  if ('main_equipment' in first || 'level' in first) return 'catalogue'
  return null
}

// ---------- the frame document ----------
export type FrameRecord = {
  exercise_id: string; name: string; profile: string; gear: string; muscle: string; cue: string
  vector_js: string; press_js: string
}

// Text placed inside <script>: no way to close the element or open a comment that changes parsing.
export const scriptSafe = (s: string) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')
const json = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

// The frame's own policy: its inline script (by nonce) and nothing else. No network, no forms, no navigation,
// and it may only be framed by this site.
export function frameCsp(nonce: string) {
  return [`default-src 'none'`, `script-src 'nonce-${nonce}'`, `style-src 'nonce-${nonce}'`, `img-src data: blob:`,
    `connect-src 'none'`, `form-action 'none'`, `base-uri 'none'`, `frame-ancestors 'self'`, `sandbox allow-scripts`].join('; ')
}

// press0, press1, press3 use the press renderer with that mode; everything else uses body().
export function pressMode(profile: string): number | null {
  const m = /^press(\d)$/.exec(profile)
  return m ? Number(m[1]) : null
}

// Four seconds a repetition. Messages from the page: play, pause, rate (0.5 or 1), loop (bool), seek (0..1).
// The frame answers with state { playing, phase } and error.
export const CYCLE_MS = 4000

export function frameHtml(r: FrameRecord, nonce: string): string {
  const rec = { exercise_id: r.exercise_id, name: r.name, profile: r.profile, gear: r.gear, muscle: r.muscle, cue: r.cue }
  const mode = pressMode(r.profile)
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(r.name)} demonstration</title>
<style nonce="${nonce}">html,body{margin:0;height:100%;background:#eef4f4;overflow:hidden}canvas{display:block;width:100%;height:100%;object-fit:contain}</style>
</head><body><canvas width="1080" height="1920" role="img" aria-label="${escapeHtml(r.name + '. ' + r.cue)}"></canvas>
<script nonce="${nonce}">
${scriptSafe(r.vector_js)}
;
${scriptSafe(r.press_js)}
;(function(){
var rec=${json(rec)},mode=${mode === null ? 'null' : mode},cv=document.querySelector('canvas');
var phase=0,playing=false,rate=1,loop=true,prev=0,broken=false;
function send(m){try{parent.postMessage(m,'*')}catch(e){}}
function paint(){if(broken)return;try{if(mode===null)body(cv,phase,rec);else draw(cv,phase,mode)}catch(e){broken=true;playing=false;send({type:'error'})}}
function state(){send({type:'state',playing:playing,phase:phase})}
function tick(now){if(playing){if(prev)phase+=Math.min(now-prev,90)*rate/${CYCLE_MS};prev=now;if(phase>=1){if(loop)phase%=1;else{phase=0;playing=false;state()}}paint()}requestAnimationFrame(tick)}
addEventListener('message',function(e){if(e.source!==parent)return;var m=e.data||{};
if(m.type==='play'&&!broken){playing=true;prev=0}else if(m.type==='pause'){playing=false}
else if(m.type==='rate'){rate=m.value===0.5?0.5:1}else if(m.type==='loop'){loop=!!m.value}
else if(m.type==='seek'){var v=+m.value;if(v>=0&&v<1){phase=v;playing=false;paint()}}
state()});
document.addEventListener('visibilitychange',function(){if(document.hidden&&playing){playing=false;state()}});
paint();if(!broken)send({type:'ready'});requestAnimationFrame(tick);
})();
</script></body></html>`
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}
