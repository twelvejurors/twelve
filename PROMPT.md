Build "Twelve", an anonymous multiplayer jury game, in this folder. `cases.json` (already here) holds the 50 cases with their answers. Deploy target: Vercel free tier. Backend: Supabase free tier.

## The game
- 12 players form a jury, read a fictional criminal case, debate in a group chat, and must reach a unanimous verdict: Guilty or Not guilty.
- No clock: they deliberate until all 12 lock the same final verdict.
- The correct answer is NEVER shown to players. Correct verdict: "Case closed. You've been summoned again." Streak +1. Wrong: "You've been dismissed from jury duty." Streak back to 0.
- Each player gets the cases in order 001 to 050, never the same case twice (right or wrong).
- First to a streak of 50 wins. Public leaderboard.
- The site must be anonymous: no owner name, no credits, no footer with any personal info.

## Stack
- Next.js (App Router, TypeScript) + Tailwind, deployed on Vercel
- Supabase: Postgres, Realtime, Row Level Security, and **anonymous sign-in** (players never need an email)
- Env vars: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, ADMIN_PASSWORD

## Players
- On first visit: sign in anonymously, then a mandatory "juror card": display name (max 24) and AT LEAST ONE of Instagram, X or Snapchat handle (TikTok optional). Validate handles with /^[A-Za-z0-9._]{1,30}$/, strip a leading @.
- Socials show as links next to the name on every chat message and on the leaderboard (instagram.com/h, x.com/h, snapchat.com/add/h, tiktok.com/@h).
- Can't take a seat without a valid social.

## Database (all with RLS)
- `players`: id (= auth uid), name, ig, x, sc, tt, record int, best int, played int, seen text[]. Everyone reads; a player edits only name/socials of their own row. record/best/played/seen are changed ONLY by server functions.
- `cases`: id text, data jsonb (everything from cases.json EXCEPT `answer`). Everyone reads.
- `answers`: case_id, verdict, explanation. NO client access at all (service role only).
- `rooms`: id, case_id, size int, status ('open' | 'deliberating' | 'done'), correct bool, started_at, closed_at. Everyone reads; no client writes.
- `seats`: room_id, player_id, vote ('guilty' | 'not_guilty' | null), final bool, scored bool, left bool, joined_at. Everyone reads; a player updates only vote/final/left on their own seat.
- `messages`: room_id, player_id, text (max 500), created_at. Everyone reads; only a seated player of that room can insert.
- `settings`: jury_size int (default 12).

## Server logic (SECURITY DEFINER Postgres functions, so it is race-free)
- `join_next_case()`: find the first case id the player hasn't seen; find an 'open' room for it with free seats or create one with settings.jury_size; insert the seat. When the room fills, set status 'deliberating' and started_at.
- Trigger on seats update: when every seat in a 'deliberating' room is final AND all votes are equal, compare with `answers`, set rooms.status='done', correct, closed_at, and in the same transaction update every seated player's record (+1 or reset to 0), best, played, and add the case to seen. If all are final but split, do nothing.

## Screen (one page, mobile friendly)
- Top band, deep oxblood #5b1220, title "Twelve" in the "Special Elite" typewriter font, tagline: "Twelve jurors. One case. No clock: you deliberate until all twelve agree. Get it right and you're summoned again. Get it wrong and you're dismissed. Everyone knows who you are."
- Status bar: case number and title, status ("Waiting for jurors 7/12", "Deliberating for 23 min. No time limit.", "Everyone locked, but the jury is split. Someone has to unlock."), your streak.
- Left: the case file in tabs: Victim, Timeline, Scene, People, Exhibits (Prosecution vs Defence columns, each exhibit labelled E1 to E8), Theories & rules. Players can read the file before sitting.
- Right: jury box with 12 round seats showing initials. A seat's ring is red when leaning Guilty, teal when leaning Not guilty; a small square marks a locked final verdict. Tally bar + counts. Buttons: Take a seat, Guilty, Not guilty, Lock my final verdict / Unlock to change my vote.
- Jury chat (realtime): only seated jurors can type; E1 to E8 typed in a message become buttons that jump to that exhibit.
- After the case closes: the result card (no answer), and a "Go to my next case" button (sets seat.left).
- Leaderboard: name, socials, current streak, best, played.
- Light and dark mode. Render all user text with textContent / escaping, never as HTML.

## Admin
- /admin, protected by ADMIN_PASSWORD (server-checked): set jury size (1 to 12, for testing), list cases with % of juries correct, view answers, delete a chat message, remove a player.

## Seed
- A script `npm run seed` that reads cases.json and fills `cases` (without answer) and `answers`.

Build in this order: database + RLS + functions (as a SQL migration file), seed script, the page, admin. Then tell me exactly which SQL to run in Supabase and which env vars to add in Vercel.
