import type { IndustryDispatchOwner } from "./data";

export type DispatchContact = {
  ownerId: string;
  name: string;
  email: string;
  company: string;
  phone: string;
};

export function directoryContact(owner: IndustryDispatchOwner): DispatchContact {
  const example = /\.example$/i.test(owner.email);
  return {
    ownerId: owner.id,
    name: example ? "" : owner.name,
    email: example ? "" : owner.email,
    phone: example ? "" : owner.phone,
    company: "",
  };
}

export function contactError(contact: DispatchContact) {
  const singleLine = (text: unknown, max: number): text is string =>
    typeof text === "string" && text.length <= max && !/\p{Cc}/u.test(text);
  if (!singleLine(contact.name, 80) || !contact.name.trim()) return "name";
  if (!singleLine(contact.email, 254)) return "email";
  const email = contact.email.trim();
  if (
    !/^[^\s@,;<>]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(email) ||
    /\.example$/i.test(email)
  )
    return "email";
  if (!singleLine(contact.company, 120)) return "company";
  if (
    !singleLine(contact.phone, 40) ||
    (contact.phone.trim() && !/^\+?[\d ().-]{5,40}$/.test(contact.phone.trim())) ||
    (contact.phone.trim() && contact.phone.replace(/\D/g, "").length < 5)
  )
    return "phone";
  return null;
}

// Keep only editable fields, never a browser-provided role, industry or deadline.
export function dispatchContacts(contacts: DispatchContact[], selected: string[]) {
  const byOwner = new Map<string, DispatchContact>();
  if (!Array.isArray(contacts) || contacts.length !== selected.length) throw new Error("INVALID_CONTACTS");
  for (const raw of contacts) {
    if (!raw || !selected.includes(raw.ownerId) || byOwner.has(raw.ownerId))
      throw new Error("INVALID_CONTACTS");
    const contact = { ...raw, company: raw.company ?? "", phone: raw.phone ?? "" };
    if (contactError(contact)) throw new Error("INVALID_CONTACT");
    byOwner.set(contact.ownerId, {
      ownerId: contact.ownerId,
      name: contact.name.trim(),
      email: contact.email.trim().toLowerCase(),
      company: contact.company.trim(),
      phone: contact.phone.trim(),
    });
  }
  return byOwner;
}
