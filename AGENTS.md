# Instructions for AI agents

This repository is a boilerplate availability portal. A company copies it, connects it to its diary system and deploys it. Read `README.md` first: it says what the portal does and has the diary endpoint contract.

## Rules

1. **Read-only.** The portal never writes to the diary system. Do not add a request that changes data there.
2. **Unknown data is never free.** If a diary record cannot be read, throw. Do not skip the record: a skipped booking makes a slot look free, and a customer gets an appointment that a rep cannot keep.
3. **Secrets stay out of chat, git and logs.** They are `DIARY_URL`, `DIARY_API_KEY`, `PORTAL_API_KEY`, `CLOUDFLARE_API_TOKEN`. Locally they are in `.env` (git-ignored). Do not print them. Do not create `.dev.vars`: if it exists, Wrangler ignores `.env`.
4. **Local commands use the local database.** `npm run db:migrate:local` and `npm run invite` without `--remote` touch only `.wrangler/`. Ask the person before you run a command with `--remote`, `npm run deploy`, or `wrangler secret put`.
5. **Customer data.** `title` and `note` of a diary record go only to an admin who selects that slot. Do not store them, log them, or send them to lead providers or to the read API.
6. Before you say the work is done, run `npm run typecheck`, `npm test` and `npm run build`.

## Set up for a company, in this order

1. `npm install`, `npm run db:migrate:local`, `npm run invite -- <the person's email> --admin`, `npm run dev`. Check that the portal runs with the demo data.
2. Ask the person for: the company name, the timezone, the appointment start times for each day of the week, and the name of the diary system.
3. Put the name and the timezone in `src/shared/config.ts`. Put the slot grid in `src/shared/time.ts`. Change the tests in `src/worker/slots.test.ts` and `src/worker/cover.test.ts` that use the old grid.
4. Replace `public/mark.svg` with the company's logo, if the person gives one.
5. Connect the diary system (below).
6. Deploy as the README says ("Recommended: Cloudflare, from GitHub"). The person must do these steps themselves: make the Cloudflare API token, add the GitHub secrets, add the secrets of the Worker. Tell them each step; do not ask them to paste a secret into the chat.
7. Make the first admin with `npm run invite ... --print-sql`, and give the person the SQL and the link.

## Connect a diary system

All of it is in `src/worker/diary.ts`. `createDiary(env)` returns a `Diary`:

```ts
interface Diary {
  staff(): Promise<Staff[]>;                                   // { id, name }
  busy(fromMs: number, toMs: number): Promise<BusyItem[]>;      // { staffId, startMs, endMs, type, title, note }
}
```

Use one of these:

- **The company can give two JSON endpoints** (README, "The diary endpoints"): change no code. Set `DIARY_URL` and `DIARY_API_KEY`.
- **The diary system has its own API:** write a new function in `diary.ts` that returns a `Diary`, and return it from `createDiary`. Add its secrets to `Secrets` in `src/worker/env.ts` and to `.env.example`.

Rules for an adapter:

- `staff()` gives only people a booking can go to, with an id that never changes for a person.
- `busy()` gives every record that touches the range, for the whole team, in as few requests as possible. The hub calls it every 20 seconds. Count the requests for one day (about 4,300 calls of `busy()` if someone is connected all day) against the rate limit of the diary system. If it does not fit, increase `REFRESH_MS` and `MAX_AGE_MS` together in `src/shared/protocol.ts` (`MAX_AGE_MS` must be more than `REFRESH_MS`).
- If the answer has pages, read all of them. If you stop at a page limit, throw.
- Times become UTC instants (epoch ms). If the diary system gives local times with no zone, convert them with `zonedDateTimeToUtc` from `src/shared/time.ts` and the timezone of the diary account.
- Cancelled or deleted records are not busy time. Everything else that is in a rep's diary is busy time.
- For an HTTP error, throw `DiaryError` with the status: the hub shows 401 and 403 as a wrong key, and waits 1 minute after 429.
- Send GET requests only. Set a timeout (`AbortSignal.timeout`).
- Add tests of the parsing to `src/worker/diary.test.ts`, with record shapes from the real system and invented names.

## Where things are

| Path | What |
| --- | --- |
| `src/shared/config.ts` | Company name, timezone |
| `src/shared/time.ts` | The slot grid, the 14-day window, timezone arithmetic |
| `src/shared/areas.ts`, `routing.ts` | UK postcode areas, and which reps a postcode goes to |
| `src/shared/protocol.ts` | WebSocket messages, slot states, `REFRESH_MS`, `MAX_AGE_MS` |
| `src/worker/diary.ts` | The diary connection (and the demo data) |
| `src/worker/hub.ts` | The Durable Object: the refresh loop and the live copy of the team |
| `src/worker/slots.ts`, `cover.ts` | Slot states and the read API answers (pure functions) |
| `src/worker/index.ts` | The HTTP routes |
| `src/worker/auth.ts`, `password.ts`, `db.ts` | Sign-in and the D1 queries |
| `src/web/pages/` | The screens |
| `src/web/api-reference.ts` | The read API reference (the API page and its Markdown export) |
| `migrations/` | The D1 schema. To change it, add a new file; do not edit an applied one |
| `.github/workflows/ci.yml` | Checks on each pull request; deploy on each push to `main` |

## Style

- Small changes. Use the code that is there before you add new code or a dependency.
- Text on the screens and in the documents is in simple English: short sentences, one meaning for each word.
- Comments say why, not what.
