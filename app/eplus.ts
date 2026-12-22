import { contactError } from "./dispatch-contact";

export const ePlusOutcomes = ["pending", "won", "lost"] as const;
export type EPlusOutcome = typeof ePlusOutcomes[number];

export const outcomeLabels = {
  pending: { zh: "待确认", en: "Pending" },
  won: { zh: "已赢单", en: "Won" },
  lost: { zh: "未赢单", en: "Lost" },
} as const;

export type EPlusRecord = {
  // Existing archives have no outcome until someone tags them.
  outcome?: EPlusOutcome;
  code: string;
  name: string;
  phone: string;
  email: string;
  notes: string;
};

export function validateEPlus(input: unknown): { value: EPlusRecord } | { error: keyof EPlusRecord } {
  const raw = input as Partial<EPlusRecord> | null;
  const trim = (value: unknown) => typeof value === "string" ? value.trim() : "";
  const code = trim(raw?.code);
  const name = trim(raw?.name);
  const phone = trim(raw?.phone);
  const email = trim(raw?.email);
  const notes = trim(raw?.notes);
  if (!code || code.length > 100 || /[\s\p{Cc}]/u.test(code)) return { error: "code" };
  const invalid = contactError({ ownerId: "", name, phone, email, company: "" });
  if (invalid === "name" || invalid === "email" || invalid === "phone") return { error: invalid };
  if (!phone) return { error: "phone" };
  if (!notes || notes.length > 1000) return { error: "notes" };
  const outcome = raw?.outcome;
  if (outcome !== undefined && !ePlusOutcomes.includes(outcome)) return { error: "outcome" };
  return { value: { code, name, phone, email, notes, ...(outcome !== undefined && { outcome }) } };
}
