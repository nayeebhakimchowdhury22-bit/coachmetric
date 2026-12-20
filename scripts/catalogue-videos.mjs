// Builds lib/app/catalogue-videos.json from a catalogue pack (CoachMetric-Exercise-Import): catalogue id ->
// [YouTube video id, channel name]. Only well-formed video ids are kept. The pack's metadata is MIT licensed
// (see its LICENSES.txt); the videos stay on YouTube and are shown with the channel's name.
// Usage: node scripts/catalogue-videos.mjs /path/to/unzipped/pack
import fs from 'node:fs'
import path from 'node:path'
const dir = process.argv[2]
if (!dir) { console.error('usage: node scripts/catalogue-videos.mjs <pack dir>'); process.exit(1) }
const rows = JSON.parse(fs.readFileSync(path.join(dir, 'exercises.json'), 'utf8'))
const out = {}
for (const r of rows) {
  if (!/^cm_[0-9a-f]{16}$/.test(r.exercise_id ?? '') || !/^[A-Za-z0-9_-]{11}$/.test(r.video_id ?? '')) continue
  out[r.exercise_id] = [r.video_id, String(r.channel ?? '').trim().slice(0, 80)]
}
fs.writeFileSync(new URL('../lib/app/catalogue-videos.json', import.meta.url), JSON.stringify(out) + '\n')
console.log(`${Object.keys(out).length} of ${rows.length} exercises have a video`)
