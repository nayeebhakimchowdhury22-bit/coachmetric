'use client'
import { useState, useTransition } from 'react'
import { importCatalogue, importManifest, uploadRenderer } from '@/app/actions/motion'
import { catalogueRow, kindOf, manifestRow, type CatalogueImportRow, type ManifestRow } from '@/lib/app/motion'

// Files are read and checked in the browser, then sent in batches. The database checks every row again.
// Order: catalogue first (so the manifest has exercises to match), then the renderer, then the manifest.
export function ImportForm() {
  const [files, setFiles] = useState<File[]>([])
  const [log, setLog] = useState<string[]>([])
  const [unmatched, setUnmatched] = useState<string[]>([])
  const [pending, start] = useTransition()
  const say = (s: string) => setLog((l) => [...l, s])

  const run = () => start(async () => {
    setLog([]); setUnmatched([])
    let catalogue: CatalogueImportRow[] = [], manifest: ManifestRow[] = [], skipped = 0
    let vector: string | null = null, press: string | null = null
    for (const f of files) {
      if (f.size > 8_000_000) { say(`${f.name}: too large, skipped.`); continue }
      const text = await f.text()
      if (/\.js$/i.test(f.name)) {
        if (/function body\s*\(/.test(text)) vector = text
        else if (/function draw\s*\(/.test(text)) press = text
        else say(`${f.name}: not a renderer file, skipped.`)
        continue
      }
      let data: unknown
      try { data = JSON.parse(text.replace(/^\uFEFF/, '')) } catch { say(`${f.name}: not valid JSON, skipped.`); continue }
      const kind = kindOf(data)
      if (kind === 'catalogue') {
        for (const raw of data as unknown[]) { const r = catalogueRow(raw); if (r) catalogue.push(r); else skipped++ }
      } else if (kind === 'manifest') {
        for (const raw of data as unknown[]) { const r = manifestRow(raw); if (r) manifest.push(r); else skipped++ }
      } else say(`${f.name}: not a catalogue or manifest file, skipped.`)
    }
    if (skipped) say(`${skipped} rows had no usable ID or name and were left out.`)

    if (catalogue.length) {
      const t = { added: 0, updated: 0, unchanged: 0, invalid: [] as string[] }
      for (let i = 0; i < catalogue.length; i += 500) {
        const r = await importCatalogue(catalogue.slice(i, i + 500))
        if (!r.ok) { say(`Catalogue: ${r.error}`); catalogue = []; break }
        t.added += r.data!.added; t.updated += r.data!.updated; t.unchanged += r.data!.unchanged; t.invalid.push(...r.data!.invalid)
      }
      if (catalogue.length) say(`Catalogue: ${t.added} added, ${t.updated} updated, ${t.unchanged} unchanged${t.invalid.length ? `, ${t.invalid.length} refused (${t.invalid.slice(0, 10).join(', ')})` : ''}.`)
    }
    if (vector || press) {
      if (!vector || !press) say('Renderer: choose both vector.js and press.js together.')
      else { const r = await uploadRenderer(vector, press); say(r.ok ? `Renderer: version ${r.data}.` : `Renderer: ${r.error}`) }
    }
    if (manifest.length) {
      const t = { added: 0, unchanged: 0, unrendered: 0, unmatched: [] as string[], invalid: [] as string[] }
      let failed = false
      for (let i = 0; i < manifest.length; i += 1500) {
        const r = await importManifest(manifest.slice(i, i + 1500))
        if (!r.ok) { say(`Manifest: ${r.error}`); failed = true; break }
        t.added += r.data!.added; t.unchanged += r.data!.unchanged; t.unrendered += r.data!.unrendered
        t.unmatched.push(...r.data!.unmatched); t.invalid.push(...r.data!.invalid)
      }
      if (!failed) {
        say(`Manifest: ${t.added} new animations waiting for review, ${t.unchanged} unchanged, ${t.unrendered} without a clip yet, ${t.unmatched.length} unmatched${t.invalid.length ? `, ${t.invalid.length} invalid` : ''}.`)
        setUnmatched(t.unmatched)
      }
    }
    if (!catalogue.length && !manifest.length && !vector && !press) say('Nothing to import.')
  })

  return (
    <div>
      <label htmlFor="mfiles">Files</label>
      <input id="mfiles" type="file" multiple accept=".json,.js,application/json,text/javascript" onChange={(e) => setFiles([...(e.target.files ?? [])])} />
      <button className="btn" type="button" disabled={pending || !files.length} onClick={run}>{pending ? 'Importing…' : `Import ${files.length || ''} file${files.length === 1 ? '' : 's'}`}</button>
      <div role="status" aria-live="polite">
        {log.length ? <ul className="small">{log.map((l, i) => <li key={i}>{l}</li>)}</ul> : null}
      </div>
      {unmatched.length ? (
        <details className="card">
          <summary>{unmatched.length} unmatched IDs (left unresolved)</summary>
          <p className="small" style={{ overflowWrap: 'anywhere' }}>{unmatched.join(', ')}</p>
        </details>
      ) : null}
    </div>
  )
}
