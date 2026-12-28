# Court Club — court session organiser

A responsive React + Supabase app for sharing informal sports sessions without user registration.

## What's included
- Upcoming event cards and shareable event URLs
- Event creation: date, start/end time, location and 1–4 courts
- 5-person-per-court capacity, calculated independently for each half
- Full-session / first-half / second-half bookings
- Private cancellation tokens stored in the booking holder's browser
- Private organiser token for event management
- Server-side capacity validation and audit records
- Supabase Realtime refresh for shared changes

## Run locally
1. Install Node.js 20+.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Create a Supabase project.
5. Run `supabase/schema.sql` in the Supabase SQL Editor.
6. Put the Supabase Project URL and anon/public key in `.env`.
7. Run `npm run dev`.

Without Supabase keys the app opens in preview mode with sample events. Preview mode is local to that browser and is not shared between people.

## Important Supabase setup note
The client reads from the `public_events` and `public_bookings` views (rather than the base tables), so token hashes are never selected by the browser.

```js
const { data: events } = await supabase.from('public_events').select('*')
const { data: bookings } = await supabase.from('public_bookings').select('*')
// attach bookings to their event by event_id before setEvents(...)
```

Also enable Realtime for `events` and `bookings` in Supabase Database → Replication. The RPCs enforce booking capacity and cancellation permissions on the server.

## Security and anonymous use
No account is required. Each booking receives a random cancellation token; the raw token is only kept in the booking browser's local storage, while a SHA-256 hash is stored in the database. The organiser receives a separate private token at event creation. Keep that token safe; it is the authority to remove other players.

This is an anonymous community tool, not identity verification. A person can enter another person's name. Consider adding an optional phone/email confirmation if identity disputes become a real issue.

## Audit
The `booking_audit` table records joins, self-cancellations and organiser removals. Add an organiser-only audit-history RPC/view before exposing audit history in the UI; do not grant public read access to the audit table.

## Deployment
Deploy the Vite app to Vercel, Netlify or Lovable's supported hosting. Add the same environment variables in the hosting dashboard. Never put a Supabase service-role key in frontend code.
