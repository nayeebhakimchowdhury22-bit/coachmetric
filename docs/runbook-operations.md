# CoachMetric operations runbook (P10/P11)

Plain steps for the founder. No secret values appear here. Where a step says "SQL editor", that is
Supabase dashboard > the project > SQL Editor > New query > paste > Run.

## 1. Emergency stop

One row of switches, enforced by the database, so it works even if the app is misbehaving.

| Switch | What it stops | Default |
| --- | --- | --- |
| `signups` | New accounts (invited clients and approved coaches) and coaches claiming a workspace | on |
| `invitations` | Coaches creating invitations | on |
| `joins` | Clients accepting invitations | on |
| `email` | Every email the app sends: invites, reminders, alerts. Queued reminders are cancelled | on |
| `imports` | Client list import from a spreadsheet (names and emails only) | off |
| `checkout` | New subscriptions and Pro/Elite switches (section 6) | off until the legal pages are approved |
| `retention_delete` | Lets the daily retention job delete (otherwise it only reports). Needs privacy sign-off | off |

Sign-in codes are sent by Supabase Auth, not the app, so `email` does not stop them. To stop those too,
turn off custom SMTP in Supabase (Authentication > Emails > SMTP Settings).

Stop everything that lets new people in or sends mail:

```sql
update public.app_controls set signups = false, invitations = false, joins = false, email = false, updated_at = now();
```

See the current state:

```sql
select * from public.app_controls;
```

Turn one back on (example):

```sql
update public.app_controls set email = true, updated_at = now();
```

Rate limits (database, shared by every server): 30 invitations an hour per business, 30 data downloads an
hour per person, 10 data requests a day per person, 10 erasures an hour per business, 20 import checks an
hour per business. A blocked person sees "You've done that a lot in a short time".

Existing users can still sign in and use the app while switches are off. To shut a single business,
set its workspace to `suspended` (`update public.workspaces set status = 'suspended' where id = '...'`).

## 2. Reminder and activity emails

Sender: `EMAIL_FROM` in Vercel, on send.coachmetric.app (Resend). SPF and DKIM are on that name; DMARC is the TXT record
`_dmarc` on coachmetric.app and must read `v=DMARC1; p=none;` in full. Replies go to `CONTACT` in lib/legal.ts, which
must be an address on a domain we own.

Every optional email carries a one-click unsubscribe (migration 0050): a List-Unsubscribe header for the mail app's own
button and a link in the footer. Both work signed out and flip the same switch as Settings. The links are signed with
`CRON_SECRET`, so changing that secret stops the links in emails already sent. Sign-in codes, invitations and plan
emails have none.

Activity emails (migration 0044) go out within about a minute and a half of a new message (either way), or a minute of
a sent check-in review. `/api/jobs/email?run=waiting` runs every minute, sends what is waiting and retries failures.
(Sending from the action itself, after its response, was tried first: on Vercel the wait did not reliably finish.) A message read within 25 seconds sends nothing, and messages in a row make one
email until they are read or 15 minutes pass. They never include the message, the reply or a client's name.
Publishing a noticeboard item (migration 0046) emails each client in its audience once. The job sends about two a
second and stops after 35 seconds, so a large audience is spread over a few minutes. Each email counts towards the
Resend plan's daily and monthly limits, which sign-in codes share.
A change of plan (migration 0048) emails the business owner within about a minute: Starter, Pro or Elite, up or down,
and the move to Starter when a paid plan ends. The personal switches don't stop it. Changing
`workspace_subscriptions.plan` by hand sends it too; set the `email` switch off first if you don't want that.

Reminders:

- Runs at 08:00, 18:00 and 01:00 UTC (Vercel Cron, `/api/jobs/email`). These stay fixed on Vercel Pro on purpose:
  the database picks who is due by each business's local day and hour, so an hourly run would send Monday
  reminders just after midnight and evening reminders from 4 pm.
- Clients: one email on their check-in day or the day after (business time zone) if that check-in is not done.
  The coach picks the day per client (`client_profiles.checkin_day`, 1 = Monday, the default).
- Coaches: at most one email per check-in week, two or three days after a check-in day that a client missed.
- Wording is generic ("You have an update in CoachMetric"); it names no client and no measurement.
- Each person can switch these off: clients in Settings, coaches in Settings. Messages and check-in replies have their own switch.
- Every email is re-checked just before sending. If the client checked in, left, switched emails off,
  or the `email` switch is off, it is cancelled instead.
- Failures retry after 15, 30, 60 and 120 minutes of job runs; the fifth failure is final (`dead`).
  The every-minute `run=waiting` job does the retries.

Check the job (counts only):

```sql
select status, kind, count(*) from public.email_outbox group by 1, 2 order by 1, 2;
```

Vercel > coachmetric-staging > Logs, filter `email job`: one line per run with queued, claimed, accepted
and failed counts.

Stop a person getting any email after a bounce or complaint:

```sql
insert into public.email_suppressions (user_id, reason)
select id, 'bounce' from auth.users where email = 'person@example.com';
```

### Job token

The job proves itself with `CRON_SECRET`. Vercel holds the value; the database holds only its SHA-256
digest in `public.job_tokens`. To rotate: generate a new random value of 48+ characters, put it in
Vercel (Settings > Environment Variables > `CRON_SECRET`, Sensitive, Production), store its digest:

```sql
update public.job_tokens set digest = sha256(convert_to('<new value>', 'UTF8')) where name = 'email_job';
```

then redeploy. Run the update in the SQL editor and clear the editor afterwards; never save the value in a snippet.

## 3. Rolling back the app

The app and the database change separately. Every migration so far only adds things, so an older app
still works against a newer database.

1. Vercel > coachmetric-staging > Deployments. Find the last good production deployment.
2. Click **...** > **Instant Rollback** (Hobby can only go back to the deployment immediately before the
   current one; Pro can pick any). It takes effect in seconds and does not rebuild.
3. Fix forward on a branch, merge, and the next production deployment replaces the rollback.

Do not roll the database back by restoring a backup to undo a code bug: that also throws away every
check-in and log entered since. Fix forward with a new migration instead.

## 4. Backups

| | Staging (now) | Production (before paying coaches) |
| --- | --- | --- |
| Supabase plan | Free: **no automatic backups** | Pro: daily backups kept 7 days |
| Data | Invented test data only | Real client data |
| RPO target 24 h | Not met (accepted: nothing real to lose) | Met by daily backups |
| RTO target 4 h | Untested on Supabase | Test a restore into a new project before launch |

Source: Supabase docs, Database Backups (free projects should export with `supabase db dump`).
Point-in-time recovery is a Pro add-on (about $100 a month for 7 days) if a 24-hour loss is too much.

Coach video replies are Supabase Storage files, which the database backups leave out (progress and meal
photos are inside the database, so they are covered). The daily retention job (`/api/jobs/retention`, 03:30 UTC)
copies each finished video once to the private Vercel Blob store `coachmetric-video-backup` (Dublin), under
`checkin-videos/<same path>`, at most 25 a night, and deletes the copy when the original is erased or purged.
It needs both `SUPABASE_SECRET_KEY` and `BLOB_READ_WRITE_TOKEN` on Vercel Production; with either missing it
copies nothing. The job's response shows `video_backup: { copied, failed, pending }`. To restore one video,
download it from the store in the Vercel dashboard (Storage > coachmetric-video-backup) and upload it to the
`checkin-videos` bucket at the same path.

After any restore, reconcile erasures first (docs/privacy-controls.md, step 4), so people who
asked to be deleted stay deleted.

Proof that a logical backup restores exactly: `npm run db:test && npm run db:backup-test` (local
test database only). Result recorded in docs/release/2026-12-18-pilot-essentials.md.

## 5. During an incident

1. Flip the relevant emergency-stop switch first.
2. Note the time (UK), what you saw, and who reported it. Keep screenshots; do not copy client data
   into chat, email or tickets.
3. Vercel logs and Supabase logs (Logs > Auth / Postgres) are kept for a limited time on free plans:
   export anything you need within a day.
4. If personal data may have leaked, follow the breach decision tree in the P06 privacy brief. The
   72-hour ICO clock starts when you become aware.
5. Fix, then turn switches back on one at a time.

## 6. Billing (Stripe)

- Plans (table `public.plans`; every plan has every feature):

  | Plan | Code in the database | Price | Active clients | Stripe price setting |
  | --- | --- | --- | --- | --- |
  | Starter | `starter` | Free | 5 | none |
  | Pro | `professional` | £25 a month | 40 | `STRIPE_PRICE_PRO` |
  | Elite | `business` | £50 a month | 150 | `STRIPE_PRICE_ELITE` |
  | Enterprise | none | Agreed by email | More than 150 | none; needs its own limit adding first |

- Only those two prices are accepted (plus `STRIPE_PRICE_PROFESSIONAL`, the first £39 price, which still counts
  as Pro but isn't sold). Anything else is logged as `price_not_allowed` and changes nothing. In Stripe, Pro and
  Elite must be two separate products, each with one monthly GBP price; the amounts there must match the table.
- Switching between Pro and Elite happens on a Stripe page that shows the amount first. It takes effect straight
  away: going up charges the difference, going down leaves a credit towards the next bills. A coach with more
  clients than Pro holds can't switch down until they archive some. The app makes the two
  customer portal set-ups it needs (switching, and "Manage billing") the first time each is used, so nothing has
  to be set in Stripe's portal settings.
- No VAT is charged: the business isn't VAT registered (22 Dec 2026), so coaches pay exactly £25 or £50. Checkout
  switches off Stripe's Managed Payments and automatic tax for each sale. When making the live prices, leave the
  tax setting unset (it can be chosen once later), add no tax rates and keep Managed Payments off. If the business
  registers for VAT, change `startCheckout`, the terms page and the prices together. Subscriptions started before
  this change stay on Managed Payments until cancelled.
- Coaches subscribe and manage cards on Stripe's own pages (Billing tab). CoachMetric never sees card
  details and sends Stripe only the business id, the coach's email and the price.
- Access follows Stripe, never the "payment complete" page: Stripe calls `/api/stripe/webhook`, the
  app checks the signature, fetches the subscription from Stripe and stores it.

| State | What the coach can do |
| --- | --- |
| Free trial (`trialing`: coaches the founder approves by hand) | Everything, up to 40 clients, with no end date |
| Active | Everything, up to the plan's clients |
| Checkout started, not paid | Unchanged (Starter or free trial kept) |
| Payment failed (`past_due`) | Existing clients keep working; adding clients pauses; 7 days to fix the card |
| Cancelled at period end | Everything until the period ends |
| Ended | Moves to free Starter. Clients over 5 stay and keep working; adding more waits for room |

**Coaches outside the UK (built, switched OFF).** With `STRIPE_OVERSEAS=on`, "Subscribe" first asks whether the
business is in the UK. UK coaches get the checkout described above, unchanged. Everyone else gets Stripe's Managed
Payments: Stripe is the seller, adds and pays over VAT or sales tax, shows local prices and answers payment questions,
for an extra 3.5% a payment. The answer is the coach's own; nothing checks it. It applies to new subscriptions only:
one that has started keeps its seller until it is cancelled. Before switching it on:

1. The tax adviser agrees to the route, and the legal adviser to selling abroad.
2. The founder reads and accepts Stripe's Managed Payments terms (Stripe, Settings > Managed Payments).
3. Both live products get the tax code `txcd_10103001` (software as a service, business use). The live prices have no
   tax setting, so tax is added on top unless the account's "Include tax in prices" setting says otherwise.
4. The terms page stops saying no VAT is charged to anyone and says who the seller is outside the UK.
5. In Stripe's test mode on a preview deployment, with `STRIPE_OVERSEAS=on`: pay from a US and an EU address, then
   switch Pro to Elite, open "Manage billing" and cancel. Plan switching on a Managed Payments subscription is untested.
6. Set `STRIPE_OVERSEAS=on` for Production in Vercel and redeploy. To undo, set it to `off` and redeploy.

**Live payments.** Production has used live Stripe since 23 Dec 2026 (first real payment taken, cancelled and
refunded that day). Preview and local stay in test mode. New subscriptions are closed until the founder opens them.

Live set-up, all on the Choudhury Group Ltd Stripe account:

- Two GBP monthly prices (£25, £50) on two products, no tax setting.
- Webhook to `https://www.coachmetric.app/api/stripe/webhook` with the nine events in `lib/billing/sync.ts`
  (`HANDLED`). Never the bare `coachmetric.app`: it redirects, and Stripe doesn't follow redirects.
- Vercel, **Production only**: `STRIPE_MODE=live`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
  `STRIPE_PRICE_PRO`, `STRIPE_PRICE_ELITE`. A live key without `STRIPE_MODE=live`, or the reverse, takes the whole
  app down, so change them together and then redeploy.
- Don't use Vercel Instant Rollback to go back to a deployment from before 23 Dec 2026 01:53 UTC: it holds the
  test settings, so real subscribers' events would fail.

**Opening paid plans** (founder's decision, once the legal adviser has approved the terms and privacy pages):

1. Make any wording changes the adviser asks for and fill the liability placeholder in `app/terms/page.tsx`. The
   draft banner doesn't track that one, so `grep -n "\[" app/terms/page.tsx app/privacy/page.tsx` should find only
   code and comments. Then set `updated` in `lib/legal.ts` to the approval date, merge, and wait for the deployment.
   Check `/terms` and `/privacy` have no "Draft for review" banner and no [square brackets].
2. In Stripe (live): both prices active, the webhook enabled, nothing outstanding on the account.
3. Open. It works at once, with no deployment:

   ```sql
   update public.app_controls set checkout = true, updated_at = now() returning checkout, updated_at;
   ```

4. On a coach's Billing page, "Subscribe to Pro" should open Stripe showing £25.00 a month, no VAT and no "Sandbox"
   label. Go back without paying.
5. After the first real subscription, run the webhook query below: expect `synced_active`, and the coach on the
   new plan with its places. Watch the first "Manage billing" and the first Pro/Elite switch too, because each
   makes its Stripe portal set-up the first time it is used.

**Closing them again** (undo). Also works at once, with no deployment:

```sql
update public.app_controls set checkout = false, updated_at = now() returning checkout, updated_at;
```

- This stops new subscriptions and Pro/Elite switches. Coaches who already pay keep their plan and keep being
  charged, and "Manage billing" still works so they can cancel.
- A Stripe payment page that was already open can still be paid for up to 24 hours. To stop that too, expire the
  open checkout sessions in Stripe.
- To undo one coach's payment, cancel the subscription and refund it in Stripe. The webhook moves them to Starter.

Check recent webhook outcomes (no personal data):

```sql
select type, outcome, received_at from public.billing_events order by received_at desc limit 20;
```

Outcomes to act on: `customer_mismatch`, `duplicate_subscription` (a business paid twice: refund and
cancel one in Stripe), `price_not_allowed`, `unknown_workspace`.

Refunds and cancellations are done in the Stripe dashboard; the webhook brings the app in line.
Missed events: re-send them from Stripe (Developers > Webhooks > the endpoint > event > Resend); because
the app always fetches the current subscription, any event for that subscription repairs it.

## 7. Settings that must stay as they are

- Vercel Authentication on for all deployments (staging is closed). Opening it needs a decision.
- Vercel function region `dub1`; Supabase project in eu-west-1 (Ireland).
- Supabase Auth: before-user-created hook on; Site URL and redirect set to `APP_ORIGIN`.
- Addresses: `www.coachmetric.app` is the app; `coachmetric.app` forwards to it (Vercel domain redirect). Pages on
  `app.coachmetric.app` forward to `APP_ORIGIN` (`lib/old-address.ts`); its `/api/` routes keep answering there. DNS is at Wix.
- Environment variables (names only): `APP_ENV`, `APP_ORIGIN`, `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `RESEND_API_KEY` (sensitive), `EMAIL_FROM`, `CRON_SECRET` (sensitive,
  also proves the Stripe webhook's database calls), `STRIPE_MODE`, `STRIPE_SECRET_KEY` (sensitive; live on Production, test on Preview),
  `STRIPE_WEBHOOK_SECRET` (sensitive), `STRIPE_PRICE_PRO`, `STRIPE_PRICE_ELITE`, `STRIPE_PRICE_PROFESSIONAL`, `STRIPE_OVERSEAS` (unset, so off).
  The Supabase secret key and database password are never put in Vercel.
