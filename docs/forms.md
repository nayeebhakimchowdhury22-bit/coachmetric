# Forms

Three kinds, all built in the same editor (`/coach/[ws]/forms`): the weekly check-in, the new client intake, and forms
the coach makes (up to 50) with **New form**. Questions can be free text, single or multiple choice, yes or no, scales or
numbers. Free text is up to 1,000 characters, kept with its line breaks and always shown as plain text.

- A form has a draft and published versions. Answers keep the version they were given to.
- The coach's own forms are sent to chosen clients. Each gets an alert, an email with a link (never the questions) and a
  row on Today, and answers at `/c/[ws]/forms/[request]`. One client has at most one unanswered copy of a form. The coach
  can withdraw an unanswered one. Removing a form withdraws unanswered copies and keeps answers.
- Answers are on the form's page and on the client's Check-ins tab.

## Documents on the intake

**Upload attachment** at the bottom of New client intake: up to 5 files, 10 MB each, 15 MB together, in the private bucket
`intake-files`. They go to each client who finishes the intake from then on, by email and on their Getting started page.
A client can open only the documents they were given, through `/intake-file/[ws]/[id]` (a two-minute link).

The email job has no key to Storage. When a client sends the intake, their own session makes a week-long link to each
document and hands over only its token (`save_intake_links`, which nobody can read back). The job fetches the files with
those links and attaches them. If it can't after three tries, the email goes with a link to the portal instead.

Database: migration `20261218000052_forms_files_nutrition.sql`. Tests: `supabase/tests/custom-forms.test.mjs`,
`supabase/tests/e2e/run-forms.mjs` and `run-custom-forms.mjs`, `lib/app/forms.test.ts`, `lib/app/intake-files.test.ts`.
