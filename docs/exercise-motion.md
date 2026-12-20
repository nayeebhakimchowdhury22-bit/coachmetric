# Exercise animation library

How the Motion-420 animation pack and the 1,500-movement catalogue are wired in (migration 0030, paste file 23).

## Model
- Catalogue movements are built-in exercises with a stable `catalogue_id` (`cm_` + 16 hex). The 34 original
  built-ins and every coach exercise keep their ids, so programmes, workout history and coach copies are untouched.
  A catalogue name may repeat an original's name; they are different exercises.
- An animation (`motion_assets`) is a record (profile, gear, muscle, cue) drawn by a versioned renderer
  (`motion_renderers`: the packaged `vector.js` and `press.js`). Both are data: later animations and renderer
  versions arrive through the import page, with no code change or deploy.
- Matching is by exact `catalogue_id` only. Unknown ids are reported back and left unresolved; nothing is matched
  by name. Manifest rows without an asset (unrendered) are counted and skipped.
- Every new or changed animation is a new version with status `pending_review`, whatever the manifest says.
  Platform admins (with MFA) approve or reject each version on `/admin/motion`; rejections need a reason.
  Decisions are kept on the version and in `motion_reviews`.
- Clients and coaches get only the newest approved version (`app.motion_live`). A coach can hide one for their own
  clients (`workspace_motion_hidden`) and still preview it. A coach's copy of a catalogue exercise uses the
  catalogue animation through `based_on`.

## Playback
- `/motion-frame/[ws]/[asset]` returns a self-contained document for an iframe with `sandbox="allow-scripts"`.
  `motion_frame()` checks the caller on every request. The response has its own CSP (nonce script only,
  `connect-src 'none'`, `frame-ancestors 'self'`, `sandbox allow-scripts`); the rest of the app keeps
  `frame-ancestors 'none'` and its normal policy.
- `components/MotionPlayer.tsx` holds every control (play/pause, half speed, loop, restart, full screen with a
  page-overlay fallback for iPhone) and talks to the frame with `postMessage`, checking the source window.
  Nothing loads until Play demonstration is pressed. It pauses when the page is hidden, scrolled away or closed.
  With reduced motion it shows the start position at half speed and waits for Play.
- No external requests, no YouTube (the catalogue's YouTube fields are ignored on import), no MP4s yet
  (the 50 MP4 encodings are alternate renders of the same clips; they can be added as another asset kind).

## Importing (staging)
1. Run paste file 23 in the Supabase SQL editor.
2. Make sure your account is in `platform_admins` and signed in with MFA.
3. Open `/admin/motion/import` and choose, from the unzipped packs: `exercises.json` (catalogue pack),
   `source/vector.js`, `source/press.js` and `manifest.json` (motion pack). Expected first result:
   1,500 added; renderer version 1; 420 waiting for review, 1,080 without a clip, 0 unmatched.
4. Review on `/admin/motion`. Re-importing the same files changes nothing.

The staff-only `CoachMetric-Review.html` from the pack is not part of the app. `docs/licenses/exercise-catalogue-LICENSES.txt`
keeps the dataset licences.

## Programme editor
The editor offers the original built-ins, the workspace's own exercises, and catalogue movements the coach has
starred or the workspace already uses, so 1,500 options aren't repeated in every picker. Coaches browse the full
catalogue on the Exercises page (with a "Has an animation" filter) and star what they want.

## Tests
`lib/app/motion.test.ts`, `supabase/tests/motion.test.mjs`, and the browser suite
`supabase/tests/e2e/run-exercise-motion.mjs` (needs `MOTION_PACK` and `CATALOGUE_PACK`).

## Video demonstrations and written steps (20 Dec)

Only 420 of the 1,500 catalogue exercises have an animation, so every catalogue exercise also gets the YouTube
video named in the catalogue pack.

- `lib/app/catalogue-videos.json` maps catalogue id to `[video id, channel]`. Rebuild it from a pack with
  `node scripts/catalogue-videos.mjs <unzipped pack>`. The pack's metadata is MIT licensed (Kinetic.place and the
  Open-Source Workout Database contributors; see the pack's LICENSES.txt). The videos stay on YouTube and belong to
  their channels; the player names the channel under every video.
- `components/DemoVideo.tsx` shows our own poster and loads nothing from YouTube until the person presses play. It
  then plays from `www.youtube-nocookie.com` (privacy-enhanced mode). The CSP allows frames from that host only
  (`lib/csp.ts`).
- Where: the client library page and workout logger (when no approved animation exists, the logger shows the
  video instead), and the coach's exercise page. The catalogue's own review status for the videos was
  "pending_review"; a coach who finds a wrong video can make their own version of the exercise with their own link.
- Written steps: `lib/app/howto.ts` gives steps and cues for the exercise's kind of movement (about 60 families
  matched by name, then by category), plus one set-up line for the equipment. Pages say these are general steps.
  An exercise's own cues or instructions always win, and coach-made exercises never get general steps. "Make
  your own version" starts from the general text so a coach can tailor it.
