// Fails if tracked files look like they contain credentials. A backstop, not a scanner.
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const patterns = [
  /sk_live_[0-9a-zA-Z]{10,}/,
  /sk_test_[0-9a-zA-Z]{20,}/,
  /sb_secret_[0-9a-zA-Z_-]{10,}/,
  /eyJhbGciOi[0-9a-zA-Z_-]{20,}\.[0-9a-zA-Z_-]{20,}/,
  /-----BEGIN (RSA |EC )?PRIVATE KEY-----/,
  /ghp_[0-9a-zA-Z]{30,}/,
]
const files = execSync('git ls-files', { encoding: 'utf8' }).split('\n').filter(Boolean)
const hits = []
for (const f of files) {
  if (f === 'package-lock.json') continue
  let text
  try { text = readFileSync(f, 'utf8') } catch { continue }
  for (const p of patterns) if (p.test(text)) hits.push(`${f} matches ${p.source.slice(0, 12)}…`)
}
if (hits.length) {
  console.error('Possible secrets found:\n' + hits.join('\n'))
  process.exit(1)
}
console.log(`No secret patterns in ${files.length} tracked files.`)
