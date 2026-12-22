import { recordScheduledWeeklyReports } from "./weekly";
/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  IMAGES?: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/signout-with-chatgpt") {
      return new Response(null, {
        status: 302,
        headers: {
          location: new URL("/cdn-cgi/access/logout", url).toString(),
          "set-cookie": "mssd_admin_link=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure",
        },
      });
    }

    if (isLegacyAuthPath(url.pathname)) {
      return Response.redirect(new URL(safeReturnTo(url.searchParams.get("return_to")), url), 302);
    }

    if (url.pathname === "/_vinext/image") {
      const images = env.IMAGES;
      if (!images) {
        const sourcePath = url.searchParams.get("url");
        if (sourcePath?.startsWith("/") && !sourcePath.startsWith("//")) {
          return env.ASSETS.fetch(new Request(new URL(sourcePath, request.url)));
        }
        return new Response("Image optimization is not configured for this deployment.", { status: 501 });
      }
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await images.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    return handler.fetch(await withAccessIdentityHeaders(request, env), env, ctx);
  },

  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(recordScheduledWeeklyReports(env.DB, event.scheduledTime));
  },
};

type ScheduledEvent = { scheduledTime: number; cron: string };


function isLegacyAuthPath(pathname: string) {
  return pathname === "/signin-with-chatgpt" || pathname === "/callback";
}

function safeReturnTo(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
}

type AccessJwtHeader = { alg?: string; kid?: string };
type AccessJwtPayload = { aud?: string | string[]; email?: string; exp?: number; nbf?: number; iss?: string; name?: string };
let accessKeyCache: { domain: string; expiresAt: number; keys: (JsonWebKey & { kid?: string })[] } | null = null;

function decodeJwtPart<T>(part: string): T | null {
  try {
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(normalized), character => character.charCodeAt(0)))) as T;
  } catch {
    return null;
  }
}

function decodeJwtBytes(part: string) {
  try {
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    return Uint8Array.from(atob(normalized), character => character.charCodeAt(0));
  } catch {
    return null;
  }
}

async function accessKeys(teamDomain: string) {
  if (accessKeyCache?.domain === teamDomain && accessKeyCache.expiresAt > Date.now()) return accessKeyCache.keys;
  const response = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(4000) });
  if (!response.ok) throw new Error(`ACCESS_CERTS_${response.status}`);
  const body = await response.json() as { keys?: (JsonWebKey & { kid?: string })[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  accessKeyCache = { domain: teamDomain, expiresAt: Date.now() + 60 * 60 * 1000, keys };
  return keys;
}

async function verifiedAccessIdentity(request: Request, env: Env) {
  const token = request.headers.get("cf-access-jwt-assertion")?.trim() ?? "";
  const teamDomain = env.CF_ACCESS_TEAM_DOMAIN?.trim().replace(/^https?:\/\//, "").replace(/\/$/, "") ?? "";
  const expectedAudience = env.CF_ACCESS_AUD?.trim() ?? "";
  const parts = token.split(".");
  if (!teamDomain || !expectedAudience || parts.length !== 3) return null;
  const header = decodeJwtPart<AccessJwtHeader>(parts[0]);
  const payload = decodeJwtPart<AccessJwtPayload>(parts[1]);
  const signature = decodeJwtBytes(parts[2]);
  if (!header?.kid || header.alg !== "RS256" || !payload?.email || !payload.exp || !signature) return null;
  const now = Math.floor(Date.now() / 1000);
  const audience = Array.isArray(payload.aud) ? payload.aud : [payload.aud ?? ""];
  const expectedIssuer = `https://${teamDomain}`;
  if (!audience.includes(expectedAudience) || payload.iss !== expectedIssuer || payload.exp <= now || (payload.nbf ?? 0) > now + 30) return null;
  const jwk = (await accessKeys(teamDomain)).find(key => key.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  return valid ? { email: payload.email.trim().toLowerCase(), name: payload.name?.trim() || payload.email.trim().toLowerCase() } : null;
}

async function withAccessIdentityHeaders(request: Request, env: Env) {
  const headers = new Headers(request.headers);
  headers.delete("cf-access-authenticated-user-email");
  headers.delete("cf-access-authenticated-user-name");
  headers.delete("oai-authenticated-user-email");
  headers.delete("oai-authenticated-user-full-name");
  headers.delete("oai-authenticated-user-full-name-encoding");
  const identity = await verifiedAccessIdentity(request, env).catch(() => null);
  if (!identity) return new Request(request, { headers });
  const displayName = identity.name || identity.email;
  headers.set("cf-access-authenticated-user-email", identity.email);
  headers.set("cf-access-authenticated-user-name", displayName);
  headers.set("oai-authenticated-user-email", identity.email);
  headers.set("oai-authenticated-user-full-name", encodeURIComponent(displayName));
  headers.set("oai-authenticated-user-full-name-encoding", "percent-encoded-utf-8");
  return new Request(request, { headers });
}

export default worker;
