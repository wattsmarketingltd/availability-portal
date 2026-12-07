/** Values from .env locally and `wrangler secret put` in production (see README). */
export interface Secrets {
  /** The base URL of the diary endpoints (see README). Not set: the portal shows invented demo data. */
  DIARY_URL?: string;
  /** Sent to the diary endpoints as `Authorization: Bearer <key>`. */
  DIARY_API_KEY?: string;
  /** Bearer key for GET /api/v1/cover. Without it the API answers 503. */
  PORTAL_API_KEY?: string;
}

export type AppEnv = Env & Secrets;
