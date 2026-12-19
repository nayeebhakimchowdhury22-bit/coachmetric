# CoachMetric brochure site (P13)

A separate static website for coachmetric.app. It is deliberately cut off from the app: no scripts, no
cookies, no analytics, no API keys, no app data and no demo accounts. Pages state only features that are
built and tested; the "Not in the pilot" list matches what is switched off in the app.

- `src/*.html`: page bodies. `build.py` wraps them in the shared header and footer and writes `public/`.
  Run `python3 site/build.py` after editing, and commit `public/`.
- `public/`: the only folder served. Strict CSP (no scripts at all), HSTS, no framing.
- `vercel.json`: settings for a **separate** Vercel project with Root Directory `site` (never the app project).

Before publishing (founder decisions, see the P13 checklist):
1. Replace the placeholder contact address (`CONTACT` in build.py) with an approved, working inbox.
2. Have the adviser complete and approve `privacy.html` and `terms.html` (remove the draft banners).
3. Approve the copy and the proposed £39 price wording.
4. Point coachmetric.app at the new project in Wix DNS; keep the app on its own host.
