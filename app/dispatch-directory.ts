import type { Database } from "./catalog";
import { industryDispatchDirectory } from "./data";
import { internalResource } from "./internal-resources";
import { readIndustryDirectory } from "./industry-routes";

// The internal page checks approval before loading any contact details.
export async function internalDispatchDirectory(db: Database) {
  const raw = await internalResource(db, "industry-partners");
  return raw ? readIndustryDirectory(raw) : industryDispatchDirectory;
}
