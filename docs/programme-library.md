# Programme library

Fourteen ready-made programmes under **Programmes > Templates**: 44 sessions, 332 scheduled days, 1,718 exercise
prescriptions, 63 catalogue exercises. The source is `CoachMetric-Programmes.json`.

## Where things live

- `lib/app/programme-library.json`: the whole dataset, minified. It ships with the app, not in the database.
- `scripts/programme-library.mjs <programmes.json> <exercises.csv>`: checks a new dataset against the exercise
  catalogue (ids, names, counts, weekly totals, checksum) and writes the shipped file. Nothing is written if a check fails.
- `lib/app/library.ts`: turns a template into an ordinary programme. `lib/app/weekly.ts`: week, date and number rules.
- `app/actions/templates.ts`: Customise a copy (a draft) and Assign (publishes one shared copy on first use).

Exercises are matched by `exercises.catalogue_id` = the dataset's `exercise_id`, never by name. If one is missing, the
coach is told which and nothing is saved.

## Week-by-week programmes (migration 0041)

- `programme_versions.weeks`: null means the same sessions repeat every week, as before. Otherwise the length, 1 to 52.
- `programme_days`: which session falls on which day of which week, the phase (learn, build, reset, review), and which
  set of numbers (`rx`) applies.
- `session_exercises.rx`: those sets of numbers, `[{sets, low, high, rest, effort}]`. The plain columns hold the ones used most.
- `session_exercises.unit` (reps or seconds), `per_side`, `mode` (strength, control, hold, cardio, mobility).
- `set_logs.seconds`: a hold or cardio. Its `reps` is 0, so records and rep-based rules ignore it.

Published versions stay frozen, schedule included. Editing makes a new version; clients keep theirs until reassigned.

## Rules chosen

- Day 1 of week 1 is the start date. A programme written Monday, Wednesday, Friday and started on a Tuesday runs
  Tuesday, Thursday, Saturday.
- `assign_programme_from` ends the current programme the day before, keeps its workouts, and puts every session on the
  calendar. Days can still be moved one at a time there.
- After the last week a client keeps that week's numbers until the coach assigns the next programme.
- A reset week counts as a planned easier week, so it is not flagged as a plateau.
- No starting loads are given: the dataset sets effort (reps in reserve), and the client's first log sets the load.
- Load never goes up by itself. The progression rule is shown to coach and client, and the coach decides.

## Rollback

Put the previous app version back first; it works with the new columns in place (its five-argument `save_programme` call
still resolves). Leave the migration in: dropping it would lose schedules and timed sets.

## Tests

`lib/app/library.test.ts`, `lib/app/weekly.test.ts`, `supabase/tests/programme-weeks.test.mjs`, `supabase/tests/e2e/run-templates.mjs`.
