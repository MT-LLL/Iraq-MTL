import { eq } from "drizzle-orm";
import { internalResources } from "../db/schema";
import type { Database } from "./catalog";
import { partnerDirectory, type PartnerDirectoryEntry } from "./data";

export async function internalResource(db: Database, key: "response-template" | "partner-managers" | "industry-partners") {
  const [row] = await db.select().from(internalResources).where(eq(internalResources.name, key)).limit(1);
  return row?.content;
}

export async function internalPartnerDirectory(db: Database): Promise<PartnerDirectoryEntry[]> {
  const raw = await internalResource(db, "partner-managers");
  if (!raw) return partnerDirectory;
  const managers = JSON.parse(raw) as Record<
    string,
    Pick<PartnerDirectoryEntry, "manager" | "managerEmail" | "managerInitials">
  >;
  return partnerDirectory.map((partner) => {
    const person = managers[partner.id];
    if (!person) return partner;
    const { manager, managerInitials, managerEmail } = person;
    return { ...partner, manager, managerInitials, managerEmail };
  });
}
