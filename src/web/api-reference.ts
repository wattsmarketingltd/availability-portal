import { COMPANY, TIMEZONE } from "../shared/config";
import { MAX_AGE_MS } from "../shared/protocol";
import { zonedTimeToUtc } from "../shared/time";

/*
 * The read API's reference, written once. The API page shows it, and the "for an agent" export is
 * made from it, so the two cannot disagree. Text in `backticks` is code.
 */

export interface Param {
  name: string;
  required: boolean;
  description: string;
}

export interface Field {
  name: string;
  type: string;
  description: string;
}

export interface Endpoint {
  id: string;
  title: string;
  path: string;
  purpose: string;
  params: Param[];
  /** The example request's query string. */
  query: (date: string) => string;
  returns: string;
  fields: Field[];
  example: (date: string) => unknown;
}

export const PURPOSE =
  `Read which ${COMPANY} sales reps are free for a customer's postcode, in 2-hour slots, for today and the next 13 days. The API only reads availability. It cannot book or change anything.`;

export const RULES: string[] = [
  "Send the key in the `Authorization` header of every request: `Authorization: Bearer <key>`.",
  "Dates and times (`date`, `start`, `end`, the `time` parameter) are UK time. `startsAt` and `endsAt` are UTC, in ISO 8601.",
  "Each slot is 2 hours. From Monday to Friday the slots start at 10:00, 13:00, 16:00 and 19:00. On Saturday they start at 10:00 and 13:00. Sunday has no slots.",
  "The reps for a postcode are the reps whose cover includes its area (for example `OX`) or its district (for example `OX1`). A postcode that no rep covers gives no reps.",
  `Each answer comes from diary data that is at most ${MAX_AGE_MS / 1000} seconds old. If the data is older, the API reads the diary again before it answers, which can add a few seconds.`,
  "The data changes at most every 20 seconds, so a request more often than that gives the same answer.",
  "`userId` is the rep's staff id in the diary system.",
];

export const AGENT_STEPS: string[] = [
  "To find free times for a customer, call `GET /availability` with the customer's postcode.",
  "Offer only slots that have at least one rep in `available`.",
  "Just before you confirm a time with the customer, call `GET /cover` for that slot to check that it is still free.",
  "The API cannot book. Book the appointment in the diary system as usual.",
  "If `available` and `unavailable` are empty in every slot, no rep covers the postcode. If only `available` is empty, no rep is free in the next 14 days.",
  "Keep the key secret. Do not show it to anyone or put it in a message.",
];

export const STATUSES: Array<[string, string]> = [
  ["booked", "The rep has a booking in the slot."],
  ["timeoff", "The rep has leave in the slot, for example training."],
  ["unconfirmed", `A Saturday slot that is free in the diary, but ${COMPANY} has not confirmed who works that Saturday. Do not offer it unless ${COMPANY} confirms it.`],
  ["past", "The slot has started."],
  ["checking", "The diary system did not answer in time. Try again in a minute."],
  ["off", "The portal has no data for this rep and slot. It is rare; try again."],
];

export const ERRORS: Array<[string, string]> = [
  ["400", "Bad input. The `error` message says what is allowed."],
  ["401", "The key is missing or wrong."],
  ["503", "The team is still loading after a restart, or no key is set on the portal. Try again in a few seconds."],
  ["500", "Something went wrong in the portal. Try again."],
];

export const SLOT_FIELDS: Field[] = [
  { name: "postcode", type: "string", description: "The postcode you sent, in upper case." },
  { name: "area", type: "string", description: "Its postcode area, for example `OX`." },
  { name: "date", type: "string", description: "The day of the slot, `YYYY-MM-DD`, UK time." },
  { name: "start", type: "string", description: "The start of the slot, `HH:MM`, UK time." },
  { name: "end", type: "string", description: "The end of the slot, 2 hours later." },
  { name: "startsAt", type: "string", description: "The start in UTC, ISO 8601." },
  { name: "endsAt", type: "string", description: "The end in UTC, ISO 8601." },
  { name: "available", type: "array of { userId, name }", description: "The reps for the postcode who are free for the whole slot." },
  { name: "unavailable", type: "array of { userId, name, status }", description: "The other reps for the postcode, and why each one cannot take the slot (see the statuses)." },
];

const POSTCODE: Param = { name: "postcode", required: true, description: "A full postcode (`OX1 1AA`), an outward code (`OX1`) or an area (`OX`)." };
const ALEX = { userId: "7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f", name: "ALEX EXAMPLE" };
const SAM = { userId: "3f2b9c1e-5a7d-4e8f-9b0c-1d2e3f4a5b6c", name: "SAM EXAMPLE" };

function exampleSlot(date: string, hour: number, samFree: boolean) {
  const startsAt = zonedTimeToUtc(date, hour, TIMEZONE);
  const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;
  return {
    postcode: "OX1 1AA",
    area: "OX",
    date,
    start: hh(hour),
    end: hh(hour + 2),
    startsAt: new Date(startsAt).toISOString(),
    endsAt: new Date(startsAt + 2 * 60 * 60 * 1000).toISOString(),
    available: samFree ? [SAM] : [],
    unavailable: [{ ...ALEX, status: "booked" }, ...(samFree ? [] : [{ ...SAM, status: "timeoff" }])],
  };
}

export const ENDPOINTS: Endpoint[] = [
  {
    id: "availability",
    title: "Every slot for a postcode",
    path: "/availability",
    purpose: "Gives every slot from now to the end of the 14 days in one answer. Use it to find free times.",
    params: [POSTCODE],
    query: () => "postcode=OX1%201AA",
    returns: "`{ postcode, area, slots }`. `slots` is in time order, and each slot is a slot object (below). Slots that have started are left out.",
    fields: [
      { name: "postcode", type: "string", description: "The postcode you sent, in upper case." },
      { name: "area", type: "string", description: "Its postcode area." },
      { name: "slots", type: "array of slot objects", description: "Every slot that has not started, in time order." },
    ],
    example: (date) => ({ postcode: "OX1 1AA", area: "OX", slots: [exampleSlot(date, 10, true), exampleSlot(date, 13, false)] }),
  },
  {
    id: "cover",
    title: "One slot for a postcode",
    path: "/cover",
    purpose: "Gives one slot. Use it to check a slot again just before you confirm it.",
    params: [
      POSTCODE,
      { name: "date", required: true, description: "`YYYY-MM-DD`, UK time, from today to 13 days ahead." },
      { name: "time", required: true, description: "The start of a slot that day, for example `10:00`. `10` and `10:00:00` also work." },
    ],
    query: (date) => `postcode=OX1%201AA&date=${date}&time=10:00`,
    returns: "One slot object (below).",
    fields: [],
    example: (date) => exampleSlot(date, 10, true),
  },
];

export const curl = (origin: string, endpoint: Endpoint, date: string, key: string) =>
  `curl -H "Authorization: Bearer ${key}" \\\n  "${origin}/api/v1${endpoint.path}?${endpoint.query(date)}"`;

const table = (head: string[], rows: string[][]) =>
  [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((row) => `| ${row.map((cell) => cell.replace(/\|/g, "\\|")).join(" | ")} |`)].join("\n");

/** The whole reference as one Markdown file, for an agent. It never holds the key. */
export function apiMarkdown(origin: string, date: string): string {
  const parts = [
    `# ${COMPANY} availability API`,
    PURPOSE,
    `Base URL: \`${origin}/api/v1\``,
    "The key is not in this file. It is in the environment variable `PORTAL_API_KEY`, or the person who gave you this file gives it to you separately.",
    "## How to use it",
    AGENT_STEPS.map((step, i) => `${i + 1}. ${step}`).join("\n"),
    "## Rules",
    RULES.map((rule) => `- ${rule}`).join("\n"),
  ];
  for (const endpoint of ENDPOINTS) {
    parts.push(
      `## GET ${endpoint.path}: ${endpoint.title.toLowerCase()}`,
      endpoint.purpose,
      table(["Parameter", "Required", "Description"], endpoint.params.map((param) => [`\`${param.name}\``, param.required ? "yes" : "no", param.description])),
      `Returns ${endpoint.returns}`,
      ...(endpoint.fields.length ? [table(["Field", "Type", "Description"], endpoint.fields.map((field) => [`\`${field.name}\``, field.type, field.description]))] : []),
      "Example request:",
      "```sh\n" + curl(origin, endpoint, date, "$PORTAL_API_KEY") + "\n```",
      "Example answer:",
      "```json\n" + JSON.stringify(endpoint.example(date), null, 2) + "\n```",
    );
  }
  parts.push(
    "## The slot object",
    table(["Field", "Type", "Description"], SLOT_FIELDS.map((field) => [`\`${field.name}\``, field.type, field.description])),
    "## Statuses in `unavailable`",
    table(["Status", "Meaning"], STATUSES.map(([status, meaning]) => [`\`${status}\``, meaning])),
    "## Errors",
    "An error answer is `{ \"error\": \"<message>\" }` with one of these HTTP statuses:",
    table(["Status", "Meaning"], ERRORS.map(([status, meaning]) => [`\`${status}\``, meaning])),
  );
  return `${parts.join("\n\n")}\n`;
}
