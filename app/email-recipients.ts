// Use the same syntax and recipient limit in the dialog and on the server.
export function parseEmailRecipients(value: string) {
  const addresses = [...new Set(value.split(/[,;，；\n]+/).map(part => part.trim().toLowerCase()).filter(Boolean))];
  const invalid = addresses.some(address =>
    !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(address) ||
    /[\u0000-\u001f\u007f]/.test(address) ||
    address.endsWith(".example") || /@example\.(com|net|org)$/.test(address)
  );
  const error = !addresses.length || invalid ? "INVALID_EMAIL_RECIPIENT" as const
    : addresses.length > 20 ? "TOO_MANY_RECIPIENTS" as const : null;
  return { addresses, error };
}
