# Availability portal

A starting point for a sales-appointment availability portal. Lead providers type a customer's postcode and see the free 2-hour slots of the sales reps who cover it, live from your diary system. Everyone signed in also sees every rep's next two weeks in a team week grid, and a map of free slots by postcode area. Administrators manage the reps and who has access. Other systems (a dialler, an AI agent) read the same availability through a small API.

It is one Cloudflare Worker: Hono for `/api`, React + Vite for the screens, D1 for users, sessions and the rep list, and one Durable Object (`AvailabilityHub`) for live availability.

**The portal only reads your diary system.** It writes nothing there, and it cannot book.

**It runs with no diary system.** While `DIARY_URL` is not set, the portal shows invented staff and bookings (every name starts with "Demo"), so you can try it first. After you set `DIARY_URL`, the demo reps stay in the Sales reps list, with the status "Not in the diary", and are not shown in availability.

Postcodes are UK postcodes. If an AI agent does the setup for you, give it `AGENTS.md`.

## Run it on your computer

1. `npm install`
2. `npm run db:migrate:local` creates the local database (under `.wrangler/`, never a live database).
3. `npm run invite -- you@example.com --admin` prints a link. Open it after the next step and set your password.
4. `npm run dev` and open http://localhost:5173.
5. On **Sales reps**, switch the reps on and type their postcode areas (for example `G` or `BS1-12`).

## Make it yours

| What | Where |
| --- | --- |
| The company name and the timezone | `src/shared/config.ts` |
| The slot grid: 10:00, 13:00, 16:00 and 19:00 from Monday to Friday, 10:00 and 13:00 on Saturday, no Sunday | `SLOT_HOURS`, `SATURDAY_HOURS` and `bookingHoursForDate` in `src/shared/time.ts` |
| The logo | `public/mark.svg` |
| The colours | `src/web/styles.css` |
| The name of the Worker and the database | `wrangler.jsonc`, and `DB_NAME` in `.github/workflows/ci.yml` |
| The connection to your diary system | `DIARY_URL` and `DIARY_API_KEY`, or `src/worker/diary.ts` |

After a change to the slot grid, run `npm test`: some tests use the grid above and must change with it.

## Connect your diary system

The diary system is the system that holds the reps' bookings and time off (a CRM, a job-management system, a calendar). There are two ways to connect it. Both are read-only.

### 1. The diary endpoints (recommended)

Give the portal two JSON endpoints. They can be a small service in front of your diary system, or part of that system. Set `DIARY_URL` to their base URL and `DIARY_API_KEY` to a key; the portal sends the key as `Authorization: Bearer <key>`.

`GET <DIARY_URL>/staff` answers with the people a booking can go to:

```json
[{ "id": "staff-1", "name": "Sam Example" }]
```

`GET <DIARY_URL>/busy?from=2026-12-07T00:00:00.000Z&to=2026-12-21T00:00:00.000Z` answers with every record that touches the time range, for the whole team:

```json
[
  { "staffId": "staff-1", "start": "2026-12-08T10:00:00Z", "end": "2026-12-08T11:00:00Z", "type": "booking", "title": "Alex Customer", "note": "1 Test Street, TE1 1ST" },
  { "staffId": "staff-1", "start": "2026-12-09T00:00:00+00:00", "end": "2026-12-10T00:00:00+00:00", "type": "timeoff", "title": "Holiday" }
]
```

- `id` must stay the same for a person. The portal keeps each rep's postcode areas against it.
- `start` and `end` must have a timezone (`Z` or an offset such as `+01:00`). A record that the portal cannot read stops that refresh, so unknown data never makes time look free.
- `type` is `booking` or `timeoff`. Any other value counts as a booking.
- `title` and `note` are optional. Only an admin who selects a slot sees them. Leave them out if admins must not see customer data in the portal.
- Errors: 401 or 403 tells the portal that the key is wrong. On 429 the portal waits 1 minute.
- Load: one `/busy` call every 20 seconds from 07:00 to 21:00 (and at other times while someone is connected), and one `/staff` call every 5 minutes. The portal waits 15 seconds for an answer.

### 2. Your own adapter

Change `createDiary` in `src/worker/diary.ts` to read your diary system directly. It must return the two functions of the `Diary` interface (`staff` and `busy`). Nothing else in the portal changes. `AGENTS.md` has the rules for an adapter.

## What comes from the diary, and what an admin sets in the portal

| | Where it lives |
| --- | --- |
| The staff list (ids and names) | The diary system |
| Bookings and time off | The diary system |
| Who is a sales rep | The portal: the **Shown** switch on Sales reps. New staff arrive switched off |
| The postcodes a rep covers | The portal: the **Postcode areas** field on Sales reps |
| The slot grid | The code (`src/shared/time.ts`) |

### Postcode areas

On Sales reps, each rep's cover shows as chips, one for each area. Type or paste more (`/`, `,`, spaces and new lines all separate) and press Enter. Only the 124 real UK postcode areas and their district numbers become chips; a wrong piece stays in the field with the reason. Each change saves at once, with Undo.

- `G/ AB/ EH` : three whole areas.
- `BS1-12` : the districts BS1 to BS12.
- `EX3/4/5/7/11/12` or `NR 1-5/13/15/16` : numbers after an area are its districts.
- `N, EX3-5` : all of N, and three districts of EX.

A postcode with a district (`BS4 1AA`, `BS4`) goes to the reps who cover BS or BS4. A postcode with only the area (`BS`) goes to every rep who covers BS or a part of it. A postcode nobody covers shows no rep: there is no catch-all rep. Districts with a letter (`E1W`) are not supported; use the number (`E1`).

## How availability stays fast and current

- A slot of the grid is **free** when no booking and no time off touches its 2 hours. A 1-hour appointment at 16:00 takes the 16:00 - 18:00 slot. A booking beats time off.
- The hub keeps one live copy of every shown rep's next 14 days. One refresh is **1 diary read for the whole team**, every 20 s (`REFRESH_MS`). The staff list is 1 read every 5 minutes.
- **No cold starts in working hours.** From 07:00 to 21:00 (`BUSY_HOURS` in `src/worker/hub.ts`) the hub refreshes even with nobody connected, and saves the copy in its own storage, so the first page or API call finds fresh data, also after a deploy. Outside those hours it refreshes only while someone is connected.
- Each browser tab holds one WebSocket. A postcode lookup is a read from memory, so results show as you type.
- **The freshness rule:** a slot shows as Available or Booked only if the diary confirmed it in the last 30 s (`MAX_AGE_MS`). Older data shows as "Checking", never as its old value. Re-check reads the whole team again at once.
- Everyone signed in receives the whole team's slots (names, areas, free or booked), for Team week and the map.
- **Not confirmed (optional).** Set `SATURDAY_CONFIRMED` to false in `src/shared/time.ts` while the diary does not say who works on a Saturday. A free Saturday slot then shows as **Not confirmed**, and the map and the API do not count it as free.

## What is in a slot (admins only)

On Team week, an admin who selects a booked slot or time off sees what the diary has in it: each record's time, `title` and `note` (`GET /api/admin/slot`). The portal reads them when the admin selects the slot, for that slot only, and does not store them. The browser does not cache the answer, and lead providers get 403.

## Availability map

`/map` shades each postcode area by the confirmed free slots, over the next 7 days, of the reps who cover the area or a part of it. One red-orange-green ramp from 0 free (red) to more than 21 free (green, `GREEN_FROM` in `src/web/map-shading.ts`), and grey for "no rep" and "checking".

`public/geo/postcode-areas.geojson` comes from [missinglink/uk-postcode-polygons](https://github.com/missinglink/uk-postcode-polygons), © Wikipedia contributors, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). The licence requires the credit on the map, so keep it in the map's credit line. The base map is OpenStreetMap, which also requires its credit there.

## Read API: who can take a slot

`GET /api/v1/cover?postcode=OX1 1AA&date=2026-12-08&time=10:00` answers with the reps who can take that 2-hour slot. `GET /api/v1/availability?postcode=OX1 1AA` answers every slot still to come in the 14 days. Both are for other systems, so they take a key, not a sign-in.

```sh
curl -H "Authorization: Bearer $PORTAL_API_KEY" \
  "https://<the portal URL>/api/v1/cover?postcode=OX1%201AA&date=2026-12-08&time=10:00"
```

The **API** page in the portal (admins only) has the full reference with working examples, and a button that downloads it as one Markdown file for an AI agent or a developer. The file never contains the key. The page and the file come from one source, `src/web/api-reference.ts`.

**Set the key** (once; the key is never printed, only copied to your clipboard on macOS):

```sh
KEY=$(openssl rand -hex 32) && printf %s "$KEY" | npx wrangler secret put PORTAL_API_KEY && printf %s "$KEY" | pbcopy && unset KEY
```

Without the key the API answers 503. For local dev, put a test key in `.env`.

## Sign-in

The portal signs people in itself; there is no outside sign-in service and no email service.

- Passwords are stored as PBKDF2-SHA256 hashes (100,000 iterations, random salt) in D1.
- A session is a random token in an HttpOnly, SameSite=Lax cookie; D1 keeps only its SHA-256 hash. Sessions last 7 days. Removing a person deletes their sessions at once.
- Every request that changes something, and every WebSocket, must come from the portal's own origin.
- Five wrong passwords in a row lock the account for 15 minutes.
- **New people:** an admin adds them on the Access screen and gets a one-time link. The admin sends the link to the person. The person opens it and sets a password. Links expire after 7 days. A forgotten password works the same way: "Password reset link".
- **The first admin** comes from the command line (`npm run invite`). That is also the way back in if every admin is locked out.

## Deploy

### Recommended: Cloudflare, from GitHub

Every push to `main` deploys, through GitHub Actions (`.github/workflows/ci.yml`): typecheck, tests and build, then the database migrations, then `wrangler deploy`. A failed check stops the deploy. Pull requests run the checks only.

You need a Cloudflare account on the Workers Paid plan: password hashing uses more CPU time than the free plan allows.

1. **Copy the code** into a repository of your own on GitHub.
2. **Cloudflare API token:** My Profile > API Tokens > Create Token > "Edit Cloudflare Workers" template. Add the permission Account > D1 > Edit. Limit it to your account.
3. **GitHub secrets:** add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` to the repository (`gh secret set <NAME>` asks for the value, so it never goes into your shell history). Then set the repository variable `DEPLOY` to `true` (`gh variable set DEPLOY --body true`). Without that variable, a push runs the checks only.
4. **Run the deploy:** push to `main`. The first deploy creates the D1 database `availability-portal` in Western Europe (change `weur` in `ci.yml` for another region). The log prints the portal's URL.
5. **GitHub variable:** set `PORTAL_URL` to that URL, or to your own domain, with no `/` at the end (`gh variable set PORTAL_URL`). Each deploy then moves the hub to the new code at once.
6. **Secrets of the Worker:** Workers & Pages > availability-portal > Settings > Variables and Secrets. Add `DIARY_URL` and `DIARY_API_KEY` as type Secret, and `PORTAL_API_KEY` if you use the read API. Deploys keep them. Until `DIARY_URL` is set, the live portal shows demo data.
7. **First admin:** `npm run invite -- you@example.com --admin --print-sql --origin https://<the portal URL>`. Paste the SQL into D1 > availability-portal > Console, then open the printed link.
8. **Your own domain (optional):** Workers & Pages > availability-portal > Settings > Domains & Routes.

### From your own computer

```sh
npx wrangler login
npx wrangler d1 create availability-portal --location weur
```

Put the database id that the second command prints into `wrangler.jsonc`. Then `npm run db:migrate:remote` and `npm run deploy`. Set each secret with `npx wrangler secret put <NAME>`. For the first admin, `npm run invite -- you@example.com --admin --remote --origin https://<the portal URL>`.

### Another host

The code uses three Cloudflare parts: Workers (the API and the screens), D1 (a SQLite database, in `src/worker/db.ts` and `src/worker/auth.ts`) and a Durable Object with WebSockets (`src/worker/hub.ts`). To use a different host, you must replace those three. The screens (`src/web`), the shared rules (`src/shared`) and the diary connection (`src/worker/diary.ts`) do not depend on Cloudflare.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Local Worker and screens with hot reload |
| `npm run invite -- <email> [--admin] [--remote \| --print-sql] [--origin <url>]` | Gives a person access and prints a set-password link; `--print-sql` prints SQL for the D1 console instead of running it |
| `npm run typecheck` | TypeScript for the Worker, the screens and the tests |
| `npm test` | Unit tests: time grid, postcode areas and routing, diary parsing, slot states, the API answers, passwords and lockout |
| `npm run build` | Production build into `dist/` |
| `npm run deploy` | Build and deploy |

## Limits

- **UK postcodes only.** The areas, the routing and the map are for the UK (`src/shared/areas.ts`, `public/geo`).
- **One slot length.** Each slot is 2 hours, and Team week draws up to 4 slots a day. More slots a day need a change to `HOURS` and `DAY_COLUMN` in `src/web/pages/TeamWeek.tsx`.
- **No booking.** The portal and the API only read. The appointment is booked in the diary system.
- **Diary changes arrive in 20 s or less.** There is no webhook.
- **Tests.** The pure logic has unit tests. The hub and the live connection do not have automated tests.

## Licence

The code has the MIT licence (`LICENSE`). The map data in `public/geo` has its own licence, CC BY-SA 3.0 (see "Availability map").
