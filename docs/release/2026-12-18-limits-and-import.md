# Rate limits (P11) and client list import (P08, first batch)

Date: 18 Dec 2026. Branch `feat/hardening-and-import`. Local disposable Postgres 16, local PostgREST and test
gateway stub. Invented people only.

## What changed

- Migration 0010: database rate limits (fixed windows, shared by every server) on invitations, data
  downloads, data requests and erasures. Export routes answer 429 when limited.
- Migration 0011: client list import. Owner with MFA only, off unless `app_controls.imports` is on.
  Names and emails only; people become planned clients on the Invite page; nothing is emailed by the
  import. Stage, preview with a reason per row, cancel without writes, commit with the exact count,
  repeat-safe, locked per business, staged rows deleted at commit/cancel and expired after 24 hours,
  undo that leaves anyone already invited alone. Never merges by name.
- CSV reader accepts exactly two columns (name, email), UTF-8 (Excel marker allowed), quoted commas and
  quotes, up to 200 rows and 100 KB. Cells that a spreadsheet would run as formulas are written as text
  (`csvCell`), including ones hidden behind leading spaces or control characters.
- Deferred to a later batch (needs P06 sign-off): historical measurements and check-ins, dates, time
  zones and units.

## Evidence

| Check | Result |
| --- | --- |
| `npm test` | PASS 46/46 (4 new CSV tests incl. formula protection) |
| `npm run db:test` | PASS 82/82 (4 rate-limit tests; 9 import tests: switch, owner/MFA/other business, size and rows, partly valid file, repeat and cancel, capacity, two imports at once, undo after later changes, expiry) |
| `npm run db:backup-test` | PASS: 45 tables, 694 rows, 52 policies identical after restore |
| typecheck, build, `check:secrets` | PASS (133 files) |
| Browser run-through | existing 24/24, privacy 14/14, import 13/13 |
