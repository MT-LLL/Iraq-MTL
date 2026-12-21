import { contactError } from "./dispatch-contact";

export type EPlusRecord = {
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
  return { value: { code, name, phone, email, notes } };
}
