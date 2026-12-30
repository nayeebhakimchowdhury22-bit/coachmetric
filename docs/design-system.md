# CoachMetric design system (Dec 2026)

One set of rules for every page, coach and client, light and dark. Tokens live in `:root` in
`app/globals.css`; every stylesheet reads them. Nothing should hardcode a colour, radius or font.

## Principles

- Neutral first. About 90% of any screen is zinc greys. Emerald marks the one primary action,
  the selected item, progress and genuinely positive states.
- Red, amber and blue only carry meaning (overdue / needs attention / waiting), and always next
  to a word. Muscle groups, sessions and metrics are told apart by their names, not colours.
- Hierarchy comes from type, alignment and spacing. A container is used only when it groups
  something; never a card inside a card.
- One primary button per view. Row actions in lists are secondary buttons.
- Nothing moves on its own. No tilt, magnetic buttons, pointer spotlights, scroll reveal, custom
  cursors, floating cards or animated backgrounds. Transitions are 120-240 ms and stop under
  `prefers-reduced-motion`.
- No stock photography inside the app. Empty states are an icon, a title and the next step.

## Tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | #fafafa | #09090b | page |
| `--card` | #ffffff | #111113 | surfaces |
| `--raise` | #f4f4f5 | #18181b | secondary surface, tags, hover fills |
| `--elev` | #ffffff | #202023 | menus, popovers, sticky bars |
| `--ink` | #18181b | #fafafa | primary text |
| `--ink2` | #52525b | #d4d4d8 | secondary text, tag text |
| `--mut` | #6b6b74 | #a1a1aa | muted text (4.5:1 on every surface) |
| `--line` / `--line2` / `--div` | #e4e4e7 / #d4d4d8 / #f0f0f1 | #2a2a2e / #3f3f46 / #1f1f23 | borders / control borders / dividers |
| `--brand` | #059669 | #34d399 | marks, charts, progress |
| `--em` | #047857 | #34d399 | emerald text and links |
| `--action` / `--action-hi` | #047857 / #065f46 | same | filled primary button and hover |
| `--sel` | #ecfdf5 | emerald 10% | selected row or nav item |
| `--down` / `--danger` | #b91c1c / #dc2626 | #f87171 | destructive text / fill |
| `--warn` | #b45309 | #fbbf24 | needs attention |
| `--info` | #1d4ed8 | #60a5fa | waiting |

Coach branding still overrides `--em` (links) and `--btn` / `--onbtn` (buttons) per workspace
(`lib/app/brand.ts`), with contrast checked and corrected.

Radius: `--r-xs` 4, `--r-sm` 6 (controls), `--r-md` 8 (buttons, inputs), `--r-lg` 10 (containers),
`--r-xl` 14 (dialogs). Spacing: `--sp1`…`--sp16` = 4, 8, 12, 16, 20, 24, 32, 40, 48, 64.

Type: Inter only. Page title `--fs-title` 26px (22px on phones), section 16px, body 14px
(15px in the client app), supporting 13px, labels 13-14px/500, metrics `--fs-metric` 28px (24px phone),
tabular numerals in tables and figures. Sentence case everywhere; no uppercase labels.

Shadows: none on cards. `--shadow-lg` for sticky bars and toasts, `--shadow-pop` for menus,
popovers, drawers and dialogs.

## Components (class names)

- Buttons: `.btn` (primary), `.btn.secondary`, `.btn.quiet`, `.btn.danger`, `.btn.small`, `.iconbtn`.
- Tags: `.pill` (neutral 4px-radius tag), `.mtag` (muscle group, neutral).
- Status: `.sbadge.pending|overdue|draft|reviewed|skip|missing` — a 6px dot plus the word.
- Figures: `.statgrid` + `Kpi` (one bordered strip split by hairlines), `.weekstrip`, `.progresskpis`.
- Facts: `.exfacts` / `.fact` (label over value; inside a card they become a plain row),
  `.kv` (label-and-value rows for a side column).
- Tabs: `.stabs` (underline tabs), `.segl` / `.segtabs` / `.viewseg` (segmented controls).
- Tables: `.tablecard` + `.dtable` (sentence-case headers, 10px rows, stacks on narrow containers).
- Panels: `.card.panel` + `.panelbar`; side panel `Drawer` (`wide` for editors); `.pop` menus;
  `dialog.dlg`; `.toast`; `.sk` skeletons; `EmptyState`.
- Charts: `components/charts/Series.tsx`, `AdherenceChart`, `Sparkline` — lines, no area fills,
  `--s1` emerald for the focus series, `--s2` blue for comparison.

## The connected journey (30 Dec 2026)
The first pass of a stronger look, on coach Today, check-in review, client Today and the workout screen. The rest of
the app still uses the sections above and picks up only the new sidebar and background.

- **One dark surface.** `.tdeck` and `.deep` (deep charcoal, `--deep`) hold only what is live: today's session, and the
  rest timer and log button during a workout. Everything else is warm off-white with hairlines.
- **The line.** `components/charts/Trace.tsx` draws records as straight segments with one end dot, like the mark. A
  missing day is a gap, never a zero. `SetLine` is one mark per set.
- **Sidebar.** One neutral rail in both themes; the current page is a solid row with a short brand mark.
- **Highlights.** `lib/app/highlights.ts` picks at most three changes for a check-in. "Improved" and "slipped" are used
  only for built-in questions; daily averages need four entries in both weeks. `outcome.ts` compares a workout only
  with the last time each exercise was logged.
- **Reply.** The coach's own words come first; saved replies, weekly actions, video and steps are `Extra` rows. Below
  1100px it opens full screen from "Write reply" and closing returns to the same place on the page.
