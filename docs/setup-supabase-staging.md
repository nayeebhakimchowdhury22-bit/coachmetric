# Setting up the Supabase staging project (P04)

For the founder. Do these in the Supabase dashboard for **coachmetric-staging** (London, eu-west-2). Never paste keys, passwords or connection strings into chat, email or tickets.

## 1. Apply the database migrations

Either way works. Use only the staging project.

- **SQL editor (simplest):** open SQL Editor, paste each file from `supabase/migrations/` in filename order, and run it. Don't run anything from `supabase/tests/`.
- **CLI (repeatable):** on your own laptop, `npx supabase login`, `npx supabase link --project-ref <staging ref>`, then `npx supabase db push`.

## 2. Turn on the sign-up gate

Authentication → Hooks → **Before User Created** → Postgres function → `public.hook_before_user_created`. Enable it.

This is what makes CoachMetric invitation-only: Supabase refuses to create any account unless the email has an open invitation or a coach approval.

## 3. Sign-in settings

Authentication → Sign In / Providers:

- **Email:** enabled. **Confirm email:** on.
- **Minimum password length:** 10, with no required characters. The app asks for 10; this makes Supabase insist on it too.
- **Secure password change** and **Require current password:** leave off. The app already sends an emailed code before any change, and coaches also need their authenticator code.
- Leave the session time limits off (Authentication → Sessions), so people stay signed in on each device.
- Leave **Allow new users to sign up** on. The hook above does the gating; switching this off would also block invited clients.
- Turn off every other provider (phone, Google and so on) for the pilot.

Authentication → Multi-Factor: enable **TOTP (authenticator app)**.

Authentication → URL Configuration:

- **Site URL:** the staging app address, once it exists (P11). Until then leave it as is.
- **Redirect URLs:** only that same address. No wildcards.

## 4. Email template: send a code, not a link

People sign in with their email and a password. The emailed code is used once to set up an account, and again only to
create, change or reset a password (`/reset`).

Authentication → Emails → **Magic Link** template. Replace the link with the code so mail scanners can't use it:

```
<h2>Your CoachMetric code</h2>
<p>Enter this code to carry on: <strong>{{ .Token }}</strong></p>
<p>It expires shortly. If you didn't ask for it, ignore this email.</p>
```

Supabase's built-in mailer is only for testing, with low limits. A custom SMTP provider (Postmark or Resend) is set up in P10.

## 5. Rate limits

Authentication → Rate Limits: keep the defaults or lower them. Email sends per hour should stay low while staging is closed.

## 6. Approve yourself as the first test coach

In SQL Editor, with a test email you control:

```sql
select public.approve_coach('you+coach@yourdomain.example', 'CoachMetric Test Coaching');
```

Then open `/reset` with that email to create your password, set up your authenticator app, and invite a second test address of yours as a client.

## 7. Keys for the app

Settings → API Keys. The app needs the **project URL** and the **publishable key** now, and the **secret key** later (server only). They go directly into the hosting provider's environment settings (P11), or into a local `.env.local` on your own laptop. Never commit them.

## Still needs a human

- Custom SMTP, sending domain, SPF, DKIM and DMARC (P10).
- Hosting the staging app on a protected address (P11).
- Confirming in a real Supabase project that the hook and MFA behave as the local tests expect. Those tests use a stand-in for Supabase Auth.
