import { z } from 'zod'

export const NOTICE_VERSION = 'pilot-2026-12'

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ message: 'Enter a valid email address.' }))

export const codeSchema = z.string().trim().regex(/^\d{6,10}$/, 'Enter the code from your email.')

// Length matters more than symbols, so that is the rule. Supabase hashes with bcrypt, which reads 72 bytes at most.
export const PASSWORD_MIN = 10
const EASY = ['password', 'qwerty', 'coachmetric', 'letmein', 'iloveyou', 'welcome', 'abcdefghij']
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`)
  .refine((p) => new TextEncoder().encode(p).length <= 72, 'Use 72 characters or fewer.')
  .superRefine((p, ctx) => {
    const no = (message: string) => ctx.addIssue({ code: 'custom', message })
    if (new Set(p).size < 4) return no('Use a wider mix of characters.')
    // A well-known word is fine with something of its own beside it, but not with only a year, a run of digits or punctuation.
    const low = p.toLowerCase()
    const word = EASY.find((w) => low.includes(w))
    const own = low.replace(word ?? '', '').replace(/0?123\d*|(19|20)\d\d|[^\p{L}\d]/gu, '')
    if (own.length < 4) no(word
      ? `Passwords built around “${word}” are the first ones people guess. Add another word or two.`
      : 'Runs of numbers are the first thing people guess. Add a word or two.')
  })

export const nameSchema = z.string().trim().min(1, 'Enter your name.').max(80, 'Use 80 characters or fewer.')

// Invitation tokens are 64 hex characters, carried in the URL fragment so they never reach server logs.
export const tokenSchema = z.string().regex(/^[0-9a-f]{64}$/)

export function tokenFromHash(hash: string): string | null {
  const t = hash.replace(/^#/, '')
  return tokenSchema.safeParse(t).success ? t : null
}

// Database errors are mapped to plain messages. Unknown errors never leak details.
const known: Record<string, string> = {
  business_invalid: 'Enter your business name (up to 80 characters).',
  busy: 'Lots of coaches are joining right now. Please try again in a few minutes.',
  motion_import_invalid: 'That file has no rows this page can import.',
  motion_renderer_invalid: 'Those renderer files are not the packaged vector.js and press.js.',
  motion_renderer_missing: 'Upload the renderer files (vector.js and press.js) before the manifest.',
  motion_review_invalid: 'Choose approve or reject, with a note of up to 500 characters.',
  motion_reason_needed: 'Say why it is rejected, so the next version can fix it.',
  motion_not_found: "That animation isn't available.",
  alert_kind_invalid: "That kind of alert can't be changed here.",
  branding_conflict: 'Branding was changed in another tab or window. Reload this page to see the latest, then try again.',
  branding_invalid: 'Use a hex colour such as #1e3a8a.',
  photo_date: 'Photos can be added for today and the 30 days before.',
  photo_pose: 'Choose front, side or back.',
  photo_invalid: 'That photo could not be used. Try another one.',
  meal_invalid: 'Check the meal: a name, a time, and numbers in range (or leave them empty).',
  meal_not_found: 'That meal is no longer there. Reload the page.',
  meal_plan_invalid: 'Check the meals: each needs protein, carbs, fat and calories, with up to 12 meals a day.',
  adherence_invalid: 'Choose the kind of day, then Yes or No for each meal.',
  meals_changed: 'Your coach has changed these meals. Reload the page, then answer again.',
  no_meal_plan: 'Your coach had no meals set for that kind of day. Reload the page to see the latest.',
  note_too_long: 'Keep feedback to 1,000 characters.',
  wearables_paused: 'Device connections are paused for maintenance. Your manual entries still work.',
  provider_invalid: 'That device type is not available.',
  state_mismatch: 'That sign-in link expired or was already used. Start the connection again.',
  prefs_invalid: 'Those choices could not be saved. Please try again.',
  checkin_day_invalid: 'That check-in day could not be saved. Reload the page and try again.',
  reminders_invalid: 'Those reminder settings could not be saved. Reload the page and try again.',
  messaging_off: 'Messages are turned off for this conversation.',
  message_invalid: 'Write a message of up to 2,000 characters.',
  messaging_clients_invalid: 'Choose up to 500 active clients.',
  message_settings_invalid: 'Hours can be up to 120 characters, and reply time between 1 and 168 hours.',
  logo_invalid: 'That logo could not be used. Try a PNG, JPEG or WebP file under 2 MB.',
  display_name_invalid: 'Enter your name, up to 80 characters.',
  business_name_invalid: 'Use 80 characters or fewer for the business name.',
  preferences_invalid: 'Choose metric or imperial units.',
  alternatives_invalid: 'Alternatives must be up to two other exercises from your library that are not archived.',
  exercise_not_in_session: "That exercise isn't in this session. Reload the page to get your coach's latest plan.",
  calendar_range_invalid: 'Choose a period of up to two months.',
  schedule_no_programme: 'Assign a programme first, then plan its sessions.',
  schedule_date_invalid: 'The plan can start today or within the next 60 days.',
  schedule_invalid: 'Check each row: a session from the current programme, a day and a time. Up to 14 a week.',
  session_not_found: 'That session is no longer planned. Reload the calendar.',
  move_invalid: 'Choose a day from today onwards, within four weeks of the planned date, and a time.',
  invitation_invalid: 'This invitation link is not valid any more. Ask your coach to send a new one.',
  already_member: "You're already a member of this coaching business.",
  adult_required: 'CoachMetric is for adults only.',
  plan_capacity: 'This coaching plan is full. Your coach needs to free up a place first.',
  approval_invalid: "We couldn't find a sign-up for this email, or it has expired. Start again from Join now.",
  forbidden: "You don't have access to do that.",
  paused: 'This is paused for a short while. Please try again later.',
  name_invalid: 'Enter your name.',
  time_zone_invalid: 'Choose a valid time zone.',
  conflict: 'This was changed somewhere else. We have loaded the latest value, please check it and try again.',
  value_out_of_range: "That value is outside the allowed range.",
  date_out_of_window: 'That date can no longer be changed.',
  metric_disabled: 'This measurement is switched off in your settings.',
  already_submitted: "You've already sent your check-in for that week.",
  week_out_of_window: "That week's check-in is closed.",
  answers_incomplete: 'Please answer every question.',
  already_reviewed: 'This check-in already has feedback.',
  templates_invalid: 'Choose between one and three messages.',
  actions_invalid: 'Each action needs a due date between today and four weeks from now, and can only be added once.',
  action_date_past: 'One of the action due dates has passed. Pick a new date, save, then send.',
  video_invalid: 'Videos must be MP4 or WebM, up to 50 MB and 10 minutes long.',
  video_missing: "The video didn't finish uploading. Try again.",
  video_not_ready: 'Your video is still uploading. Wait for it to finish, then send.',
  draft_conflict: 'This review was changed in another tab or window. We have loaded the latest version, check it and try again.',
  skip_reason_invalid: 'Choose a reason from the list.',
  skip_already_requested: "You've already asked to skip that week.",
  answers_invalid: 'One of the answers is not valid. Reload the page and try again.',
  form_name_invalid: 'Give the form a name of up to 60 characters.',
  form_questions_invalid: 'A form needs 1 to 15 questions, each with a question of up to 140 characters.',
  form_options_invalid: 'Choice questions need 2 to 8 different options, each up to 60 characters.',
  form_number_invalid: 'Number questions need a lowest value below the highest value.',
  form_needs_required: 'Make at least one question required.',
  form_missing: "That form isn't there any more. Reload the page.",
  form_limit: 'You can have up to 50 forms. Remove one you no longer use first.',
  form_not_published: 'Publish the form before you send it.',
  form_clients_invalid: 'Choose at least one active client.',
  form_closed: "Your coach has taken this form back, so there's nothing to answer.",
  form_already_sent: "You've already sent this form.",
  answer_too_long: 'Keep each written answer to 1,000 characters.',
  file_invalid: 'That file could not be used. Try a PDF, Word, Excel, PowerPoint, text or image file under 10 MB.',
  file_limit: 'You can attach up to 5 documents, 15 MB in total. Remove one first.',
  file_missing: "The document didn't finish uploading. Try again.",
  file_still_there: "The document couldn't be removed. Try again.",
  import_file_invalid: 'That file could not be read. Use the food diary export from MyFitnessPal, from the last 12 months.',
  form_no_draft: 'There is no draft to publish. Make a change first.',
  unit_invalid: 'Choose kilograms or pounds.',
  phase_name_invalid: 'Give the phase a name of up to 60 characters.',
  phase_goal_invalid: 'Choose lose, gain or maintain.',
  phase_dates_invalid: 'A new phase must start after the current one started, and within a year back or 60 days ahead.',
  phase_rate_invalid: 'The planned weekly rate must be above 0% and at most 2%. Leave it empty for a maintain phase.',
  phase_baseline_invalid: 'Starting weight must be between 30 and 300 kg.',
  client_archived: 'This client is archived.',
  exercise_name_invalid: 'Give the exercise a name of up to 60 characters.',
  exercise_fields_invalid: 'Check the muscle group, equipment, aliases (up to 8), cues (600 characters) and instructions (1,500 characters).',
  exercise_link_invalid: 'The demonstration link must start with https:// and be up to 300 characters.',
  exercise_name_taken: 'You already have an exercise with that name.',
  exercise_not_found: "That exercise isn't available here.",
  exercise_archived: 'That exercise is archived. Restore it or choose another.',
  selection_invalid: 'Choose between 1 and 100 exercises.',
  habit_name_invalid: 'Give the habit a name of up to 60 characters.',
  habit_name_taken: 'You already have a habit with that name.',
  habit_fields_invalid: 'Check the habit type, tier, unit (12 characters), cue (140 characters) and days a week (1 to 7).',
  habit_rule_invalid: 'Check the target: yes/no has none; numbers need a minimum or maximum; scales are 1 to 10; times need a start and end.',
  habit_kind_locked: 'This habit already has entries, so its type cannot change. Make a new habit instead.',
  habit_not_found: "That habit isn't available.",
  habit_dates_invalid: 'Start within the last week or the next 60 days, and end on or after the start.',
  habit_already_assigned: 'This client already has that habit for those dates.',
  habit_locked: 'This habit opens when every Foundation habit reaches 75% over the last 30 days.',
  habit_paused: 'Your coach has paused this habit for now.',
  habit_linked: 'This one fills in from what you already log.',
  habit_value_invalid: 'That value is not valid for this habit.',
  intake_already_sent: "You've already answered these. Your coach has them.",
  send_key_missing: "We couldn't send it. Reload the page and try again.",
  session_not_assigned: "That session isn't in your current programme.",
  sets_invalid: 'Add at least one set.',
  sessions_invalid: 'A programme needs between 1 and 7 sessions.',
  exercises_invalid: 'Each session needs between 1 and 12 exercises.',
  weeks_invalid: 'Check the weekly schedule: every week needs a session, and every session its own numbers for that week.',
  start_invalid: 'Choose a start date from the last 7 days to the next 180, and a session time.',
  version_not_published: 'Publish the programme before assigning it.',
  target_overlap: 'A later target already exists. Change that one instead.',
  request_kind_invalid: 'Choose what you would like to ask for.',
  request_closed: 'This request is already closed.',
  request_status_invalid: 'Choose how this request was handled.',
  export_needed: "Download this client's data first, then send it to them and mark the request done.",
  erase_needed: 'Erase the client from their profile page to complete this request.',
  archive_first: 'Archive the client first, then erase their data.',
  import_empty: 'There is nobody to add from this file.',
  import_too_many_rows: 'Files can have up to 200 people. Split the list and import it in parts.',
  import_too_large: 'Files can be up to 100 KB.',
  import_not_staged: 'This import has already been finished, cancelled or has expired. Upload the file again.',
  import_not_committed: 'Only a finished import can be undone.',
  import_count_mismatch: 'The number of people changed. Check the preview and confirm again.',
  import_changed: 'Your client list changed since this preview (another import or an invitation). Upload the file again to check it.',
  board_title_invalid: 'Give it a title of up to 120 characters.',
  board_body_too_long: 'Keep the text to 4,000 characters or fewer.',
  board_link_invalid: 'Links must start with https:// and have no spaces.',
  board_time_zone_invalid: 'Choose a time zone from the list.',
  board_event_time_missing: 'Give the event a date and a start time.',
  board_event_place_missing: 'Add a place or an online link for the event.',
  board_event_end_invalid: 'The end must be after the start.',
  board_event_started: 'This event has started, so answers are closed.',
  board_poll_options_invalid: 'A poll needs 2 to 6 different options, each up to 80 characters.',
  board_poll_locked: "Someone has voted, so the options can't change now. You can still edit the question and text.",
  board_kind_locked: "An item's type can't change. Make a new one instead.",
  board_archived: 'Restore this item before editing it.',
  board_recipients_invalid: 'Choose at least one active client (up to 500).',
  board_published_before: 'This has been published, so archive it instead of deleting it.',
  board_option_invalid: 'Choose one of the options.',
  board_not_found: "That item isn't available.",
  board_fields_invalid: 'Check the details and try again.',
  not_found: "This isn't available any more.",
  rate_limited: "You've done that a lot in a short time. Please wait a while and try again.",
  confirm_mismatch: "The name you typed doesn't match. Type it exactly as shown.",
}
// The coach's side of a full plan (the shared message above is written for clients).
export const COACH_PLAN_FULL = 'Your plan is full: every client place is in use, and open invitations count too. Archive a client or cancel an invitation to free a place, or choose a bigger plan in Settings, Billing.'

// A page from before a release can call a database function that has since changed. Trying again won't help; refreshing will.
export const UPDATED = 'CoachMetric has been updated since you opened this page. Refresh the page, then try again.'

export function friendlyError(message: string | undefined): string {
  if (message?.startsWith('Could not find the function')) return UPDATED
  for (const k of Object.keys(known)) if (message?.includes(k)) return known[k]
  return 'Something went wrong. Please try again.'
}
