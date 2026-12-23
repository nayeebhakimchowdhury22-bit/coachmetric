# Website screenshots

Every product picture on the public website is a real screen, taken from the app running on your own machine with invented
people: coach Jordan Hale of "Hale Performance", client Uma Patel and the rest of the demo roster. Nothing is drawn or edited.
A picture is either the whole screen or a straight crop of one. Never point these scripts at the live site or at real clients.

## Refresh them after the app changes

1. Set up the local test stack in `supabase/tests/e2e/README.md` (Postgres, PostgREST, the sign-in stub), build the app and
   run `npm start`. Keep `E2E_JWT_SECRET` in your shell; it is a local test value.
2. Load the story: `supabase/tests/e2e/reset.sh`, then `scripts/marketing/seed.sh`, then
   `CATALOGUE_PACK=<folder> MOTION_PACK=<folder> node scripts/marketing/prepare.mjs`
   (the unzipped exercise catalogue and approved animation packs).
3. Take the pictures (about two minutes): `node scripts/marketing/capture.mjs`
4. Rebuild and restart the app, then make the link-preview picture: `node scripts/marketing/og.mjs`
5. Look at every picture, then run `node supabase/tests/e2e/run-landing-tour.mjs`.

Steps 2 and 3 go together: the script plays the story through (Uma checks in, Jordan replies), so reload it before each run.

## What it writes

| Where | What |
|---|---|
| `/tmp/marketing-originals` (`OUT=` to change) | Full-size PNGs and `provenance.json` (page, size, app revision, date). Keep these out of the repository. |
| `public/photos/site/` | The WebP sizes the site serves, and `coachmetric-og.jpg` |
| `components/marketing/shots.json` | Picture sizes, and where the outlined parts are. Written by the script; don't edit it by hand. |

The script stops with an error if a page is not the one it expects or an outlined part can't be found, so a changed screen
can't slip through as a wrong picture. To add one, call `shoot()` in `capture.mjs` and use its name with `<Shot name="…">`.

## Before publishing new pictures

- Only invented names, numbers and messages are visible; no email addresses, tokens or browser bars.
- Wearable pages show their "Demo data" label.
- The words next to each picture still describe what the app does today.
