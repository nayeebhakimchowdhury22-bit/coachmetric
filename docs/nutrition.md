# Nutrition

Clients log meals at **Nutrition** (`/c/[ws]/nutrition`, in the More sheet on phones and the sidebar on desktop).
Coaches see them and set targets on the client's **Nutrition** tab.

- A meal is a time and a name. Calories, protein, carbs and fat are optional; an empty box is stored as null and
  shown as "not logged". Totals only add meals that have a figure and say how many don't, so an unlogged meal
  never reads as zero. A day with no meals shows "Nothing logged yet", not 0 kcal.
- Optional photo per meal (shrunk on the phone, redrawn as WebP on the server like progress photos). The bytes are
  only served by `/meal-photo/[ws]/[id]` to the client and the workspace owner.
- Coach feedback on a meal is visible to the client and is labelled that way. Private notes stay elsewhere.
- Targets (calories, protein, carbs, fat, each optional) run from a date onward; history is kept. Only the
  coach sees them: clients see each day's plain totals, with no target, amount left, progress bar or chart.
- Same edit window as daily entries: today and the 30 days before. Archived clients can read and delete, not add.
- Database: migration `20261218000036_nutrition.sql` (tables `meals`, `nutrition_targets`; functions `save_meal`,
  `set_meal_photo`, `delete_meal`, `meal_photo`, `comment_meal`, `set_nutrition_targets`). Both tables are in the
  client's data download and are removed when a client is erased.
- Tests: `supabase/tests/nutrition.test.mjs` (database), `supabase/tests/e2e/run-nutrition.mjs` (browser), `lib/app/nutrition.test.ts`.

## Nutrition Planning (meal plans)

Coaches set meals at **Nutrition Planning** (`/coach/[ws]/nutrition`, then one client). Each client has up to two
lists, **Training day** and **Non-training day**; meals are named Meal 1, Meal 2, … by their place in the list.

- Each meal has protein, carbs, fat and calories, plus an optional line on what to eat. Calories are worked out
  (4/4/9) until the coach types their own.
- Saving applies from today. Earlier days keep the meals they had. Saving no meals ends that list.
- The client is asked every day, in the daily log (phone row, "Log all", the wider form) and on their Nutrition page:
  did you stick to each meal, Yes or No for Meal 1, Meal 2, …, with one optional comment for the day. Every meal needs
  an answer before it saves. It can be changed for 30 days.
- Answers from before 23 Dec were one Yes or No for the whole day. They are kept as they were (`meals_kept` is null),
  shown as "answered for the whole day", and never counted as meals, because a whole-day No doesn't say which were missed.
- The question counts towards the day ("3 of 6 logged"), so a day is not done without it. It does not block saving
  other measurements, because those are often logged before the day's last meal.
- Which list applies: a logged workout or a session planned on the calendar makes it a training day; if the client's
  calendar is in use, any other day is a non-training day; otherwise the client says. They can always switch it.
  A kind of day with no meals is not asked about. The rule is `dayTypeOn` in `lib/app/meal-plan.ts`.
- An answer keeps a copy of the meals it was about, so changing the plan never rewrites history.
- The coach reads the answers in the weekly check-in review ("Stuck to meals" and the day-by-day list), on the client's
  Nutrition tab and under their meal plan.
- Database: migration `20261218000045_meal_plans.sql` (tables `meal_plans`, `meal_adherence`; functions `set_meal_plan`,
  `save_meal_adherence`) and `20261218000047_meal_answers_each.sql` (`meals_kept`, one per meal; `adhered` is "every
  meal"). Both are in the client's data download and are removed when a client is erased.
- Tests: `supabase/tests/meal-plans.test.mjs`, `lib/app/meal-plan.test.ts`, `supabase/tests/e2e/run-meal-plan.mjs`.
