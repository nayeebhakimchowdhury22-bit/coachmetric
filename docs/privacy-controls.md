# Privacy controls (P07)

Built while the privacy review (P06) is **not signed off**. Everything here works on invented data; the
choices marked "needs approval" must be confirmed by a UK privacy specialist before real clients join.

## What exists

| Control | Where | Notes |
| --- | --- | --- |
| Choice history | `consent_events` | Notice version, purpose, granted or withdrawn, timestamp. Weight and reminder emails are off/on switches in client Settings, as easy to withdraw as to give. |
| Download my data | Client Settings > Your data | JSON file of everything held about the client in that business. Built in the database (`export_my_data`), so it matches the coach's copy exactly. |
| Download their data | Coach > client page > Their data | Owner only (`export_client_data`). The export is written to the audit log; that entry is the evidence an access request needs. |
| Requests | Client Settings > Your data | Delete, correct, object. The requester is the signed-in client, so identity is verified by sign-in. Withdraw any time. |
| Request queue | Coach > Today (notice) > Data requests | Due date is one month from receipt. A request is not the action: an access request can only be marked done after a download made after it arrived; an erasure request is only completed by the erasure. |
| Erasure | Coach > client page > Their data | Client must be archived first; the owner retypes the client's name. Deletes measurements, check-ins, feedback, workouts, targets, choices, notifications, their invitation and reminder emails, and removes their access. Writes a deletion ledger row (ids only). |
| Retention job | `/api/jobs/retention`, daily 03:30 UTC | Reports counts only. Deletes nothing unless `app_controls.retention_delete` is switched on. |
| Restore reconciliation | `job_reapply_erasures` | After any restore, erases again every client in the deletion ledger that came back. |
| Free-text answers | Weekly check-in, intake and the coach's own forms | Up to 1,000 characters each. Read only by the client and the workspace owner, in the client's data download, removed on erasure, never sent to AI assistance. See docs/forms.md. |
| Not built, so off | Analytics, session replay, marketing | No tables, no routes, no scripts. |

## Proposed retention periods (needs approval)

| Data | Proposal | Function |
| --- | --- | --- |
| Archived client's record | 12 months after archive | `app.retention_days('archived_client')` |
| Used, expired or revoked invitations (hold an email) | 90 days | `closed_invitation` |
| Finished reminder email rows | 90 days | `finished_email` |
| Audit log (ids only, no content) | Kept; review with counsel | not deleted |

To change a period, ship a migration that replaces `app.retention_days`. Then, and only after approval,
switch deletion on in the SQL editor:

```sql
update public.app_controls set retention_delete = true, updated_at = now();
```

Check the next morning's Vercel log line `retention job { mode: 'applied', ... }`.

## Where a person must act

1. **Approve purposes and periods** (P06 specialist), before `retention_delete` is switched on.
2. **Requests that don't come through the app** (email, phone): confirm the person's identity, then
   ask them to use Settings > Your data, or the coach handles it from the client page. Record nothing
   extra in chat or email.
3. **After an erasure**, the client's sign-in account still exists but has no access. If they belong
   to no other business, delete it in Supabase: Authentication > Users > find the email > Delete user.
4. **After restoring a backup**: first re-apply the deletion ledger from the newest copy, then run
   `select public.job_reapply_erasures('<job token>')` in the SQL editor (the token is the
   CRON_SECRET in Vercel). The result is the number of clients erased again.
5. **Data breach**: follow the decision tree in the P06 brief.

## Logs

The app logs counts, error types and Stripe error codes only. Stripe error messages are cut to 300
characters with email addresses masked. No request bodies, measurements, answers or feedback are logged.
