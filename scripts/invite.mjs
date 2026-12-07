// Gives a person access and prints a one-time link to set their password.
// Use it for the first administrator; after that, admins add people on the Access screen.
//
//   npm run invite -- name@example.com --admin
//   npm run invite -- name@example.com --admin --remote --origin https://portal.example.com
//   npm run invite -- name@example.com --admin --print-sql --origin https://portal.example.com
//     (no Wrangler login: paste the SQL into the D1 console in the Cloudflare dashboard)
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => (flag(name) ? args[args.indexOf(name) + 1] : undefined);

const email = args.find((arg, i) => !arg.startsWith("--") && args[i - 1] !== "--origin")?.trim().toLowerCase();
// No quotes or spaces allowed, so the address is safe inside the SQL literal below.
if (!email || !/^[^\s@'"\\]+@[^\s@'"\\]+\.[^\s@'"\\]+$/.test(email)) {
  console.error("Usage: npm run invite -- name@example.com [--admin] [--remote | --print-sql] [--origin https://your.domain]");
  process.exit(1);
}
const remote = flag("--remote");
const printSql = flag("--print-sql");
const role = flag("--admin") ? "admin" : "provider";
const origin = (value("--origin") ?? "http://localhost:5173").replace(/\/+$/, "");

const token = randomBytes(32).toString("base64url");
const tokenHash = createHash("sha256").update(token).digest("hex");
const expiresAt = Date.now() + 7 * 24 * 60 * 60_000;

const sql = [
  // An existing person keeps their role unless --admin is given.
  `INSERT INTO app_users (email, role) VALUES ('${email}', '${role}') ON CONFLICT (email) DO UPDATE SET role = ${role === "admin" ? "'admin'" : "app_users.role"}`,
  `DELETE FROM setup_links WHERE email = '${email}'`,
  `INSERT INTO setup_links (token_hash, email, expires_at) VALUES ('${tokenHash}', '${email}', ${expiresAt})`,
].join("; ");

if (printSql) {
  // Only the token's hash is in the SQL; the link itself is printed here and nowhere else.
  console.log("\nRun this in the Cloudflare dashboard: D1 > availability-portal > Console.\n");
  console.log(`${sql};`);
} else {
  execFileSync("npx", ["wrangler", "d1", "execute", "DB", remote ? "--remote" : "--local", "--command", sql], {
    stdio: ["ignore", "ignore", "inherit"],
  });
}

console.log(`\n${email} has ${role === "admin" ? "administrator" : "availability-only"} access${remote ? "" : printSql ? " once the SQL has run" : " (local database)"}.`);
console.log("Open this link to set the password. It works once and expires in 7 days:\n");
console.log(`  ${origin}/set-password?token=${token}\n`);
