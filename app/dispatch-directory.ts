import { env } from "cloudflare:workers";
import { and, eq, inArray } from "drizzle-orm";
import { users } from "../db/schema";
import type { Database } from "./catalog";
import { industryDispatchDirectory } from "./data";

// The existing installation already has the nominated address. Resolve only
// that exact mailbox, regardless of the order or number of administrators.
const educationMailbox = "b7f9f3fee9dce1d63c2670fa0bebd2b55a902ac05002da37ebb7528a771d619b";

async function matchMailbox(candidates: (string | null)[]) {
  for (const candidate of candidates) {
    const address = candidate?.trim().toLowerCase();
    if (!address || !address.endsWith("@huawei.com")) continue;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(address));
    const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    if (hex === educationMailbox) return address;
  }
  return "";
}

async function educationEmail(db: Database) {
  const config = env as Cloudflare.Env & {
    MSSD_EDUCATION_MANAGER_EMAIL?: string;
    MSSD_ADMIN_EMAILS?: string;
  };
  const configured = config.MSSD_EDUCATION_MANAGER_EMAIL?.trim().toLowerCase();
  if (configured) return /^[^\s@,;]+@huawei\.com$/.test(configured) ? configured : "";
  const existing = await matchMailbox((config.MSSD_ADMIN_EMAILS ?? "").split(/[,;\s]+/));
  if (existing) return existing;
  const accounts = await db
    .select({ email: users.email })
    .from(users)
    .where(
      and(
        eq(users.status, "approved"),
        inArray(users.identityType, ["huawei_admin", "huawei_cn", "huawei_local"]),
      ),
    );
  return matchMailbox(accounts.map((row) => row.email));
}

// Call only after the approved internal account check, both on page load
// and at submission. Browser-supplied names and email addresses are ignored.
export async function internalDispatchDirectory(db: Database) {
  const email = await educationEmail(db);
  return industryDispatchDirectory.map((owner) => (owner.id === "DISP-EDU-SM" ? { ...owner, email } : owner));
}
