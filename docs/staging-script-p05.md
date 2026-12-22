# Staging script: P05 signed-in walk-through

Run on staging only, with invented names and made-up numbers. Two browsers (or one normal and one
private window) so the coach and the client are separate sessions.

Before: paste `2-checkins-and-training.sql` into the Supabase SQL editor once (after the first setup file).

## Coach (browser 1)
1. Open `/reset`, enter your approved coach email and the code, choose a password, finish authenticator setup.
2. Invite: create an invitation for a second email you control. Copy the link.
3. Programmes → New programme → name it, add two sessions, Publish. Check "Version 1 is live".

## Client (browser 2)
4. Open the invitation link, enter the emailed code, choose a password, enter an invented name, confirm 18+ and the notice.
5. Today: enter steps and sleep. Check "Saved" appears under each. Body weight is not shown.
6. Previous day: change a number. Check it saves.
7. Settings: switch on Body weight. Today now shows it.
8. Check-in: answer all questions and send.

## Coach (browser 1)
9. Today: the client appears under "Check-ins to review". Review, pick two messages, Send.
10. Clients → the client → assign the programme from today, set a steps target. Print report opens and prints.

## Client (browser 2)
11. Check-in: the feedback shows. Press "Got it".
12. Train: log the suggested session. Turn on aeroplane mode, press Save (a "No connection" message),
    turn it off, press Save again. Recent workouts shows it once.

## Isolation
13. In browser 2, change the address to the coach page (`/coach/<id>`): it must say Not found.
14. Coach archives the client: the client sees "paused" and cannot type. Restore afterwards.

Record pass/fail for each step in the release note.
