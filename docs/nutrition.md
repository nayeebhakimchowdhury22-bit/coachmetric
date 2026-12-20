# Nutrition

Clients log meals at **Nutrition** (`/c/[ws]/nutrition`, in the More sheet on phones and the sidebar on desktop).
Coaches see them and set targets on the client's **Nutrition** tab.

- A meal is a time and a name. Calories, protein, carbs and fat are optional; an empty box is stored as null and
  shown as "not logged". Totals only add meals that have a figure and say how many don't, so an unlogged meal
  never reads as zero. A day with no meals shows "Nothing logged yet", not 0 kcal.
- Optional photo per meal (shrunk on the phone, redrawn as WebP on the server like progress photos). The bytes are
  only served by `/meal-photo/[ws]/[id]` to the client and the workspace owner.
- Coach feedback on a meal is visible to the client and is labelled that way. Private notes stay elsewhere.
- Targets (calories, protein, carbs, fat, each optional) run from a date onward; history is kept. Clients without
  targets see their totals and a line saying no targets are set.
- Same edit window as daily entries: today and the 30 days before. Archived clients can read and delete, not add.
- Database: migration `20261218000036_nutrition.sql` (tables `meals`, `nutrition_targets`; functions `save_meal`,
  `set_meal_photo`, `delete_meal`, `meal_photo`, `comment_meal`, `set_nutrition_targets`). Both tables are in the
  client's data download and are removed when a client is erased.
- Tests: `supabase/tests/nutrition.test.mjs` (database), `supabase/tests/e2e/run-nutrition.mjs` (browser), `lib/app/nutrition.test.ts`.
