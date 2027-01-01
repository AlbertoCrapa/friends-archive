# API usage — where the numbers live

The outside services this app leans on are metered by somebody else, on
dashboards we don't own. This is where to look, and what the app now keeps for
itself.

## 1. One place, ours: `/admin`

Signed in as an operator, the account menu has an **Admin** item, and API usage
is the tab it opens on. (**Overview** sums up every tab and lists what needs
attention.) The page shows:

- **Per provider**: calls spent against that provider's own window (RAWG bills
  by calendar month, OMDb and the Open Library budget reset daily), the share
  the cache saved and failures over 30 days, the busiest day where the cap is a
  daily one, and otherwise an **estimate** for the end of the month: what is
  spent so far, plus the days left at the average of the last seven full days.
- **The calls themselves**, filtered by period, provider, outcome, endpoint or
  status. The filters are in the URL, so a view can be reloaded or shared.
  Totals are set against the same stretch just before, cut at the same time of
  day; when the record does not reach that far back, no comparison is shown.
  Below: calls per day (or hour), hours of the day, a sortable table by
  endpoint, provider or status with failure rate and waits, the newest
  failures, and a CSV of the filtered rows (`/admin/export`).

Totals are counted by the database. The charts, waits, tables and the CSV are
added up from the newest 10,000 matching calls (`MAX_CALLS` in
`lib/usage/query.ts`), and the page says so when a period holds more. All days
and hours are UTC. Who made a call is not recorded.

Access is `ADMIN_EMAILS` in the environment — a comma-separated list. Unset or
empty means nobody, and `/admin` returns 404 for everyone including you. It is
not a database role on purpose: the operator is whoever the deployment says it
is, which is already the set of people holding the service role key.

### What it is and isn't

It counts calls **at the door**, in `lib/providers/http.ts` — the single
function every provider adapter already goes through. So it is exact about
what this app asked for, and it is the only thing that can attribute a spike
to an endpoint or a day.

It is **not** the bill. Two honest gaps:

- `cached` is **inferred**, not reported. Next's fetch cache sits in front of
  these calls and is shared across all users; nothing in the response says "I
  came from the cache", so a response returning in under 15 ms is treated as
  one that never crossed the network. Generous on purpose — over-counting an
  upstream call is the safe direction to be wrong in.
- Anything that calls a provider **without** going through `fetchJson` — a
  script, a curl, a second deployment sharing the key — is invisible here and
  still counts against the real quota.

For both reasons the provider's own page stays the source of truth for
billing, and this page is the source of truth for trend and blame.

## 2. The providers' own pages

| Key | Provider page | What they actually limit |
|---|---|---|
| `TMDB_API_KEY` | [themoviedb.org/settings/api](https://www.themoviedb.org/settings/api) | No monthly cap. Throttles at roughly 50 requests/second per key. There is no usage total to read — the daily shape on `/admin` is the only view of volume. |
| `RAWG_API_KEY` | [rawg.io/apidocs](https://rawg.io/apidocs) (signed in, your key page shows the month's count) | **20,000 requests/month** on the free tier. The only key here that can realistically run out; when it does, RAWG stops answering for the rest of the month. |
| `OMDB_API_KEY` | [omdbapi.com](https://www.omdbapi.com/apikey.aspx) | **1,000 requests/day** on the free tier. A new key works only after opening the link in their email. |
| `GEMINI_API_KEY` | [aistudio.google.com/usage](https://aistudio.google.com/usage) | A daily cap set by Google. The 500/day on `/admin` is our own budget; cinema photos may use at most 100 of it. `GEMINI_MODEL` changes the model. |
| — (Instagram) | none | No key and no agreement: public posts are read signed out, one per pasted link, and nothing is kept. It can stop working any day. Not on `/admin`; the hosting logs say which way in gave nothing (`[instagram] door …`). See below. |
| `NEXT_PUBLIC_MAPBOX_TOKEN` | [console.mapbox.com](https://console.mapbox.com) | Maps and cinema search. Public by design, so restrict it to our domains there. Not on `/admin`. `MAPBOX_TOKEN`, if set, is used on the server. |
| — (Open Library) | [openlibrary.org/developers/api](https://openlibrary.org/developers/api) | No key, no bill, no dashboard. They rate-limit by IP when hammered. The 5,000/day figure on `/admin` is **our** budget, set to catch a runaway loop, not their rule. |
| `SUPABASE_SERVICE_ROLE_KEY` / anon key | Supabase dashboard → **Reports** and **Settings → Usage** | Database size, egress, monthly active users, storage. Not request counts per key — Supabase meters the project, not the credential. |

### Reading Instagram posts

`lib/providers/instagram.ts` tries the post's page, then the site's own GraphQL
query, then the embed page, and at last oEmbed (caption and one picture). Only
the page gives the caption of each slide.

- **The query stopped answering**: Instagram retired its `doc_id`. Copy the new
  one from yt-dlp's `instagram.py` into `INSTAGRAM_DOC_ID`, or into the file.
- **Try the three by hand**: `npx tsx lib/providers/instagram.test.ts <post link>`.
- **Gemini**: one call per post, whatever its length. A one-minute reel is about
  6,000 tokens, a 16-slide post about 17,000. Google's terms ask for the paid
  tier when the app is offered to people in Europe.

## 3. Why a blown quota is quiet

`fetchJson` never throws: a timeout, a 429 or a 401 all return `null`, and the
UI falls back to manual entry. That is deliberate — a dead provider must not
break adding an item — but it means **the first symptom of a spent key is
"search stopped finding things"** with nothing in the interface to point at.
The failures panel on `/admin` is where that shows up: a run of 429s against
one provider is a throttle, a run of 401s is a key that was rotated or
revoked.

## 3b. What stops a quota from being spent

From the outside in:

1. **Caches.** On the device, then Next's fetch cache, shared by everybody.
2. **The interface.** Adding a title waits for a pause in typing and has a cap per session
   (`hooks/useExternalSearch.ts`). Global search calls out only on Enter: 15 new searches an hour, 50
   a day (`lib/search.ts`).
3. **Each person.** Every API route has a `rateGuard()` with a limit per minute, most with one per
   day. Person and cinema pages use `mayLook()`: members only, 60 a minute, 1,000 a day. The count is
   per server instance: it slows one person down, it is not exact.
4. **Everybody.** `fetchJson` reads how much of a quota is gone (`quotaUsed()` in
   `lib/usage/record.ts`) and makes no more calls to that provider past **95%**. Global search leaves
   RAWG alone from 80%.

A new route or page that reaches a provider needs step 3. `generateMetadata` runs before the layout
checks who is there, so it needs it too.

## 4. Running it

1. Run `docs/migrations/2026-09-22_api_usage.sql` in the Supabase SQL editor.
   Until then `/admin` says so plainly and every number is a zero.
2. Set `ADMIN_EMAILS` in `.env.local` and in the Vercel project's environment
   variables.
3. Optional, recommended: schedule the prune so the table doesn't grow
   forever. In Supabase → Database → Cron:

   ```sql
   SELECT cron.schedule('prune-api-usage', '0 4 * * *',
                        $$SELECT public.prune_api_usage(90)$$);
   ```

## 5. Adding a provider

Add one entry to `PROVIDER_METERS` in `lib/usage/providers.ts` (id, label, key
env, quota, their dashboard) and teach `providerForUrl` its hostname. Nothing
else needs to change: any adapter that calls `fetchJson` is counted from its
first request, and the `/admin` cards and charts pick it up from the registry.

## 6. Storage

The meter is one append-only row per call — provider, endpoint shape, ok,
status, cached, duration, timestamp. The key itself is never stored: endpoint
labels are built from the URL **path** only, and the query string, which is
where TMDB and RAWG carry the credential, is dropped before anything is
written. RLS is on with no policies, so the table is unreadable by anon and
authenticated alike; only the service role touches it.
