import { env } from "cloudflare:workers";

declare const __RECEIPT_PREVIEW_ORIGIN__: string | undefined;

export function receiptOrigin() {
  // Never derive a token-bearing link from a client-supplied host or request header.
  if (typeof __RECEIPT_PREVIEW_ORIGIN__ === "string" && __RECEIPT_PREVIEW_ORIGIN__) return __RECEIPT_PREVIEW_ORIGIN__;
  const configured = (env as unknown as Record<string, string | undefined>).MSSD_SITE_URL;
  return (configured || "http://localhost:3000").trim().replace(/\/+$/, "");
}
