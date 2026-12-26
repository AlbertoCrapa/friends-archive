# The Friend Archive

Your friends' group chat forgets everything. The Friend Archive keeps one shared
list per group, with films, TV series, books and video games, and each member's own status,
rating and notes on top.

**[Open the app](https://friends-archive-two.vercel.app)**. It is free, has no ads, and installs on
a phone or a computer from the browser.

## What it does

### New

- **What do we watch tonight?** Say who is there. The app picks from the group's own list, leaving
  out what anyone present has already seen or passed on. Filter by length or streaming service.
- **Cinemas near you.** The closest cinemas on a map, anywhere in Europe, with photos where there
  are any. In Italy, many also show their programme, with a link to the tickets. Mark your
  favourites and they come first.
- **Ratings that lead somewhere.** Rate what you finish, and the group's recommendations follow the
  titles it liked best and say why.
- **Bring the list you already have.** Paste a note, a chat or a CSV. AI turns it into entries, and
  you check them before anything is saved.
- **Offline, all of it.** Home, groups, news, cinemas and people you have opened work without a
  connection. Statuses, ratings, notes, comments, new titles, follows and favourite cinemas wait on
  the device and sync later.

### The basics

- Private or public groups, with requests to join
- A status per member: planned, in progress, finished or not interested
- Notes and comments on every title, for the group to read
- Paste a link, or share one to the app, and the entry is filled in
- News, new releases and the people you follow on Home
- Import and export of a whole archive

## Built with

Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, Framer Motion, and Supabase for the
database and sign-in. It is hosted on Vercel.

## Run it locally

You need Node.js 20 or later and a free [Supabase](https://supabase.com) project.

1. Clone the repository and run `npm install`.
2. Set up the database by following [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md), then run the
   files in [docs/migrations](docs/migrations) in date order.
3. Create `.env.local`:

   ```bash
   # Required
   NEXT_PUBLIC_SUPABASE_URL=
   NEXT_PUBLIC_SUPABASE_ANON_KEY=
   SUPABASE_SERVICE_ROLE_KEY=      # server only, never expose it

   # Each one turns on a part of the app
   TMDB_API_KEY=                   # films, series and people
   RAWG_API_KEY=                   # video games
   OMDB_API_KEY=                   # critics' scores
   GEMINI_API_KEY=                 # AI import, social links, cinema photos
   NEXT_PUBLIC_MAPBOX_TOKEN=       # maps and cinema search
   ADMIN_EMAILS=                   # who can open /admin
   ```

4. Run `npm run dev` and open <http://localhost:3000>.

The service worker behind offline mode is best tried on a production build:
`npm run build && npm start`.

More detail: [data model](docs/DATA_MODEL.md) and [external APIs](docs/API_USAGE.md).

## Data sources

Films, series and people from TMDB, books from Open Library, games from RAWG, cinemas from
OpenStreetMap and Mapbox, showtimes from WebTic, cinema photos from Wikimedia Commons and the
cinemas' own websites, credited in the app.

This product uses the TMDB API but is not endorsed or certified by TMDB.

## About the project

A hobby project, made to learn full-stack development and for friends to use. It is not intended
for commercial use.

## Licence

The code is under the [MIT licence](LICENSE). Data and images from the sources above keep their own
terms.
