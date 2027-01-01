# The Friends Archive — guide for whoever changes the code

Read this first, whether you are an AI assistant or a person coming back after months. It says what
the app is today, where things are, and the rules that are easy to break without noticing.
`CLAUDE.md` in the root only points here.

| For | Read |
| --- | --- |
| Tables, columns, access rules and why they are so | [docs/DATA_MODEL.md](../docs/DATA_MODEL.md) |
| Setting up Supabase, and the list of SQL files | [docs/SUPABASE_SETUP.md](../docs/SUPABASE_SETUP.md) |
| Outside services, their limits, `/admin` | [docs/API_USAGE.md](../docs/API_USAGE.md) |
| Who it is for, tone, taste | [PRODUCT.md](../PRODUCT.md) |
| History only, not how things are now | `docs/PROJECT_PLAN.md`, `docs/UI_AUDIT.md`, `docs/UI_CHANGES.md` |

When a document and the code disagree, the code is right: fix the document in the same change.

---

## 1. Names and words

- The app is **The Friends Archive**, plural: the archive you make *with your friends*. "The Archive"
  and "The Friend Archive" are old names. Address: <https://www.thefriendsarchive.com>.
- The four media types are stored as `movie`, `tv_series`, `book`, `video_game`. Never store or type
  "film" as a value. In sentences and local variables "film" is fine.
- Statuses are `plan_to_consume`, `consuming`, `completed`, `not_interested`, shown everywhere as
  Planned, In progress, Completed, Not interested (`getStatusLabel()` in `types/index.ts`).
- A **nudge** is one friend pointing another at a title. Never call it an invite: that word belongs
  to groups.
- The interface is in English.

## 2. Stack

Next.js 15 (App Router), React 19, TypeScript strict, Tailwind CSS 4, Radix UI primitives,
Framer Motion, lucide-react, Recharts, Mapbox GL. Supabase for the database and sign-in, Vercel for
hosting (region `fra1`). No state library: `useState`, and small module stores read with
`useSyncExternalStore`.

Commands: `npm run dev`, `npm run build`, `npx tsc --noEmit`. There is no test runner: each
`*.test.ts` is a script, run with `npx tsx lib/nudges.test.ts`. Logic that can break gets one.

## 3. Pages

| Route | What it is |
| --- | --- |
| `/` | Landing page |
| `/login`, `/register`, `/reset-password`, `/update-password` | Sign-in. New accounts must be on the email allowlist |
| `/dashboard` | Home: your groups, nudges from friends, tonight, new releases, people you follow, news, public groups |
| `/groups/[groupId]`, `/settings`, `/groups/new` | A group: its titles, tonight, recommendations. `?item=<id>` opens a title |
| `/search` | Global search |
| `/people/[id]` | A person from TMDB and their work |
| `/cinemas`, `/cinemas/[id]` | Cinemas on a map, photos, programme |
| `/news` | The news feed |
| `/profile/[nickname]` | A member's profile and statistics |
| `/share` | Where links shared to the installed app arrive |
| `/admin`, `/admin/export` | Operator only (`ADMIN_EMAILS`), 404 for everybody else |
| `/ballot`, `/ui-stress` | Design tests. `/ui-stress` is 404 in production |

`/discover` redirects to the public groups on Home. There is no pricing or upgrade page.
`app/(dashboard)/layout.tsx` sends visitors to `/login`; `middleware.ts` only refreshes the session.

## 4. Where code goes

| Folder | What is in it |
| --- | --- |
| `app/` | Pages, `api/` routes, server actions in `app/actions/` |
| `components/features/<area>/` | One folder per area of the product |
| `components/micro/`, `components/ui/` | The UI kit. **Look here before making a control** |
| `components/layout/` | Header, bottom tabs, page transitions |
| `hooks/`, `lib/` | Shared behaviour and logic. Most files open with a comment saying why they exist |
| `lib/providers/` | The only code that knows the shape of an outside service's answers |
| `lib/usage/` | The meter on outside calls |
| `docs/migrations/` | SQL, one file per change |
| `public/sw.js` | The service worker behind offline mode |

Files that explain a whole feature: `lib/nudges.ts`, `lib/search.ts`, `lib/tonight.ts`,
`lib/home.ts`, `lib/offline.ts`, `lib/freshness.ts`, `lib/cinemas.ts`, `lib/news.ts`.

## 5. Rules that must hold

**Data**

- Rules live in the database: RLS policies, checks, triggers and `SECURITY DEFINER` functions. The
  browser talks to Supabase directly with the public key, so a check that is only in the interface is
  not a check.
- Clients come from `lib/supabase/client.ts` and `lib/supabase/server.ts` (`middleware.ts` has its
  own). `lib/supabase/service.ts` skips every access rule: operator code only, after
  `requireAdmin()`.
- Never `select('*')`. Fetch related rows in one nested select. No polling, no Realtime.
- `added_by` is set by the database rules and never changes.
- Status, rating and note are personal. Title, tags, details and artwork are shared by the group.
- A missing `item_statuses` row means Planned. `completed` and the `consumption_records` row go
  together: use `hooks/useItemStatus`, do not write one without the other.
- Images are links to three hosts only. `safeImageUrl()` and the database checks hold the same list.

**Database changes**

- One new file in `docs/migrations/`, dated, safe to run twice, breaking nothing for people already
  using the app. The owner pastes it in the Supabase SQL Editor: nobody runs it for them.
- Never edit a file that has already been run. Write a new one.
- The app must keep working before the file is run (hide the feature, or read without the column).
- `revoke execute … from public, anon` on every function, plus `authenticated` when only a trigger or
  another function calls it. Pin `search_path`.
- Add it to the list in `docs/SUPABASE_SETUP.md` §17 and describe it in `docs/DATA_MODEL.md`.

**Outside services**

- Keys stay on the server, except the Mapbox token. Every metered call goes through `fetchJson()` in
  `lib/providers/http.ts`, which counts it, never throws, and stops at 95% of a quota.
- An outside failure must never stop somebody from adding a title.
- Every API route asks who is calling and has a `rateGuard()`. A page whose address holds an outside
  id asks `mayLook()` first, **in `generateMetadata` too**: that runs before the layout's check.
- Do not call out while the user types when their own data can answer. See `docs/API_USAGE.md`.

**Secrets.** The repository is public. No keys, no `.env`, no personal emails, in files or in
examples.

## 6. How the main features work

**Titles outside and inside groups.** A title found on Home, in Search or on a person's page opens in
`home/TitleSheet`; one that is in a group opens in `media/ItemSheet`. Both are drawn with
`media/WorkSheet`. `external_id` (`tmdb:movie:693134`, `tmdb:tv:…`, `openlibrary:book:…`,
`rawg:game:…`) is the same in every group, and is how the app knows two entries are one title.

**The story and the scores.** Plot, cast and where to watch are read when a title opens and cached,
never stored (`useItemStory`). Critics' scores come from OMDb (`useCritics`).

**Add from a post.** A pasted link is read on the server and nothing of it is kept. On Instagram the
whole post is read (`lib/providers/instagram.ts`): every slide, its caption, the video and its sound.
Gemini must copy the words that name a title before giving the title, and a film TMDB cannot reach
from those words is dropped. Keep that order: without it the model invents titles.

**Global search.** Typing looks only at titles of your own groups. Enter asks the outside services,
and the answer is kept a week for everybody. 15 new searches an hour and 50 a day per person, counted
on the device (`PER_HOUR`, `PER_DAY` in `lib/search.ts`), with a looser limit on the server.

**Nudges.** Four kinds: `for` (you would love it), `together` (pick an evening, or
  none: "one of these days"), `swap` (I take
yours, you take mine) and `forgotten` (still on our list; only for a title in a group).

- They are sent from a title in a group (`send_nudge`) or from any title (`send_nudge_work`). Both
  go through `nudge_people`, which holds every limit.
- `NudgeFeed` in the layout reads them once; `NudgeInbox` opens a new one as a pop-up, one per visit;
  `NudgeReminders` keeps them on Home.
- Saying yes adds nothing to any list. If the title is in one of the receiver's groups, the nudge
  links there, and finishing it there closes the nudge. If it is in none, the nudge has its own "I
  watched it" button, and its page can be opened to add the title to a group. That button only closes
  the nudge: with no group there is nowhere to keep a status or a rating.
- The sender hears a yes and a finish, never a "not now", and is never told why a nudge did not go.
- The drawings in `public/nudges/` are made from `scripts/nudge-art.html`.

**Tonight.** Picks from what the group already keeps, leaving out what anyone present has finished or
passed on. Several streaming services can be on at once.

**Notifications.** The bell shows join requests (read from their own table) and rows of
`notifications`, written only by database functions. No phone notifications yet.

**Back and freshness.** Pages stay on the device for minutes (`staleTimes`). A write marks them old
(`lib/freshness.ts`) and `RouteFreshness` refreshes behind the scenes. Back must restore the page as
it was, open sheet included, without an entrance animation (`lib/cameBack.ts`, `useBackCloses`).

**Offline.** The service worker keeps opened pages. Your own changes wait in an outbox and sync;
changes to what others have are refused offline (`blockedOffline`).

**Plans.** `subscriptions` limits how many groups a person can own or join. The app is free, nothing
is sold, and a plan is changed by hand.

## 7. Interface

- Tokens in `app/globals.css`, never loose hex values. Dark, system font, blue accent `#2c99f8`,
  radii 6 / 10 / 16.
- Use the kit: `Button`, `GlideSelect`, `ChoiceChip`, `RubberSegment`, `StatusMark`, the
  `DialogSheet` parts. No native selects, no new pill styles.
- Text meets WCAG AA. Touch targets are 44px. Check 390px and 1280px wide, nothing overflowing.
- Phone dialogs are sheets from the bottom, and Back closes them.
- Horizontal rows drag with the mouse and settle on a step (`DragScroll`).
- Loading shows what is already known, then skeletons of the real shape. Errors say what to do next.
- Motion is short and explains something. Respect `prefers-reduced-motion`.
- A page about one thing shows only that thing: no loosely related filler.

## 8. Working here

- Work on `develop`. `main` is production and is updated only when the owner asks.
- Reuse before writing; the smallest change that solves it.
- Before saying it works: types, the related tests, a build, and a look at the screen on phone and
  desktop sizes.
- Update these documents in the same change.

## 9. Not built, on purpose

Payments, email digests, phone notifications, file uploads, sign-in with Google or GitHub.
