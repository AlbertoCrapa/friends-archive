<p align="center">
  <img src="public/icon-192.png" width="96" alt="" />
</p>

<h1 align="center">The Friends Archive</h1>

<p align="center">Track together. Remember always.</p>

<p align="center">
  <a href="https://www.thefriendsarchive.com"><b>thefriendsarchive.com</b></a>
  ·
  <a href="LICENSE">MIT licence</a>
</p>

The archive you make with your friends. Your group chat forgets every recommendation; this keeps
them in one shared list of films, TV series, books and video games. Each member adds their own
status, rating and notes.

It is free and has no ads. It runs in the browser and installs on a phone or a computer. New
accounts are approved by email: ask from the [sign-up page](https://www.thefriendsarchive.com/register).

## What it does

**Keep the list**

- Private or public groups, with requests to join.
- A status for each member: planned, in progress, finished or not interested.
- Notes, comments and ratings on every title.
- Paste a link, or share one to the installed app, and the entry fills itself in.
- Paste a note, a chat or a CSV, and AI turns it into entries. You check them before anything is
  saved.
- Export a whole group to a file, and import it again.

**Decide what to watch**

- **Tonight:** say who is there, and the app picks from the group's list, leaving out what anyone
  present has already seen or passed on. Filter by length or by the
  streaming services you have.
- IMDb, Rotten Tomatoes and Metacritic scores, awards and reviews on every film and series.
- Recommendations that follow what the group rated highest, and say why.
- News, new releases and the people you follow, on Home.

**Nudge a friend**

- Send one friend, or several, a title you think they will love, from any page and even if it is in
  no group. Propose an evening together, swap one title for another, or remind them of something
  forgotten in the list.
- They answer when they open the app. You hear a yes, never a "not now", and there are limits so
  nobody gets pestered.

**Find anything**

- One search for films, series, games, books and people, with filters. It looks through your own
  groups first.

**Go to the cinema**

- The closest cinemas on a map, anywhere in Europe, with photos where there are any.
- In Italy, many cinemas also show their programme, with a link to the tickets.

**Use it offline**

- Pages you have opened work without a connection. Changes such as statuses, ratings, comments and
  new titles wait on the device and sync later.

## Built with

Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4 and Framer Motion. Supabase provides
the database and sign-in, with row level security on the data. The app is hosted on Vercel.

## Run it locally

You need Node.js 20 or later and a free [Supabase](https://supabase.com) project.

1. Clone the repository and install the packages:

   ```bash
   git clone https://github.com/AlbertoCrapa/friends-archive.git
   cd friends-archive
   npm install
   ```

2. Set up the database by following [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md), then run the
   files in [docs/migrations](docs/migrations) in date order.

3. Create `.env.local`. Git ignores it, so your keys stay on your computer.

   ```bash
   # Required
   NEXT_PUBLIC_SUPABASE_URL=
   NEXT_PUBLIC_SUPABASE_ANON_KEY=
   SUPABASE_SERVICE_ROLE_KEY=      # server only: it bypasses every access rule

   # Optional: each one turns on a part of the app
   TMDB_API_KEY=                   # films, series and people
   RAWG_API_KEY=                   # video games
   OMDB_API_KEY=                   # critics' scores
   GEMINI_API_KEY=                 # AI import, social links, cinema photos
   NEXT_PUBLIC_MAPBOX_TOKEN=       # maps and cinema search
   ADMIN_EMAILS=                   # who can open /admin, separated by commas
   ```

4. Run `npm run dev` and open <http://localhost:3000>.

Offline mode is best tried on a production build: `npm run build && npm start`.

## Find your way around

| Folder | What is in it |
| --- | --- |
| [app](app) | Pages, API routes and server actions |
| [components](components) | The interface: features, layout and shared controls |
| [lib](lib) | Logic, data providers and the Supabase clients |
| [docs](docs) | [Data model](docs/DATA_MODEL.md), [database setup](docs/SUPABASE_SETUP.md), [API usage](docs/API_USAGE.md) and migrations |
| [.github/copilot-instructions.md](.github/copilot-instructions.md) | How the app works today and the rules for changing it, for people and AI assistants |

## Data sources

Films, series and people come from TMDB, critics' scores from OMDb (page links from
Wikidata), books from Open Library, games
from RAWG, and cinemas from OpenStreetMap and Mapbox. Showtimes come from WebTic. Cinema photos come
from Wikimedia Commons and the cinemas' own websites, and are credited in the app.

This product uses the TMDB API but is not endorsed or certified by TMDB.

## Licence

The code is released under the [MIT licence](LICENSE): use it, change it and share it, as long as
you keep the copyright notice. Data and images from the sources above keep their own terms.

This is a hobby project by Alberto Crapanzano, made to learn full-stack development and for friends
to use.
