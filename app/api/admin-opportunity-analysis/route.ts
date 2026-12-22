import { saveOpportunityAnalysis } from "./save";
import { env } from "cloudflare:workers";

type RuntimeEnv = {
  DB?: D1Database;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  MSSD_ADMIN_EMAILS?: string;
};

type AccessClaims = {
  email?: string;
  common_name?: string;
  aud?: string | string[];
  iss?: string;
  exp?: number;
  nbf?: number;
};

type AccessIdentity = {
  actorId: string;
  kind: "admin" | "service";
};

const runtimeEnv = () => env as unknown as RuntimeEnv;
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function decodeJsonPart<T>(part: string): T {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(part))) as T;
}

function configuredAdmin(email: string): boolean {
  const admins = (runtimeEnv().MSSD_ADMIN_EMAILS ?? "")
    .split(/[,;\s]+/)
    .map(value => value.trim().toLowerCase())
    .filter(Boolean);
  return admins.includes(email.trim().toLowerCase());
}

async function verifyAccessJwt(request: Request): Promise<AccessIdentity | null> {
  const configuration = runtimeEnv();
  const teamDomain = (configuration.CF_ACCESS_TEAM_DOMAIN ?? "").trim().replace(/^https?:/i, "").replaceAll("/", "");
  const expectedAudience = (configuration.CF_ACCESS_AUD ?? "").trim();
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!teamDomain || !expectedAudience || !token) return null;

  const parts = token.split(".");
  if (parts.length !== 3) return null;

  try {
    const claims = decodeJsonPart<AccessClaims>(parts[1]);
    const now = Math.floor(Date.now() / 1000);
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    const expectedIssuer = `https://${teamDomain}`;
    if (claims.iss !== expectedIssuer || !audiences.includes(expectedAudience)) return null;
    if (typeof claims.exp !== "number" || claims.exp <= now) return null;
    if (typeof claims.nbf === "number" && claims.nbf > now + 30) return null;
    const email = claims.email?.trim().toLowerCase();
    const isAdmin = Boolean(email && configuredAdmin(email));

    const keysResponse = await fetch(`${expectedIssuer}/cdn-cgi/access/certs`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(4000),
    });
    if (!keysResponse.ok) return null;
    const keySet = await keysResponse.json() as { keys?: Array<JsonWebKey & { kid?: string; alg?: string }> };
    const header = decodeJsonPart<{ alg?: string; kid?: string }>(parts[0]);
    if (header.alg !== "RS256" || !header.kid) return null;
    const jwk = keySet.keys?.find(key => key.kid === header.kid && (!key.alg || key.alg === "RS256"));
    if (!jwk) return null;

    const publicKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const signedContent = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      decodeBase64Url(parts[2]),
      signedContent,
    );
    if (!valid) return null;
    // Least-privilege exception: bind the existing MEED service caller to the SHA-256
    // fingerprint of its common_name claim (the claim equals the Access client ID).
    // The fingerprint is not a credential and is scoped only to this analysis endpoint.
    const commonName = claims.common_name ?? "";
    const commonNameDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(commonName));
    const commonNameHash = Array.from(new Uint8Array(commonNameDigest)).map(byte => byte.toString(16).padStart(2, "0")).join("");
    const isMeedIngestService = commonNameHash === "50d18cf3d45c5ba8bb46544975f3811e08ca867d66bc034cfd5e86377e6ab478";
    if (!isAdmin && !isMeedIngestService) return null;
    if (isAdmin && email) return { actorId: email, kind: "admin" };
    if (isMeedIngestService) return { actorId: "service:MTL GitHub Actions MEED Ingest", kind: "service" };
    return null;
  } catch {
    return null;
  }
}

async function authorize(request: Request) {
  const identity = await verifyAccessJwt(request);
  if (!identity) return { response: json({ ok: false, error: "ADMIN_ACCESS_REQUIRED" }, 401) };
  const db = runtimeEnv().DB;
  if (!db) return { response: json({ ok: false, error: "D1_NOT_CONFIGURED" }, 500) };
  return { identity, db };
}

export async function GET(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const requested = (url.searchParams.get("priority") ?? "P0,P1,P2,WATCH")
    .split(",")
    .map(value => value.trim().toUpperCase())
    .filter(value => ["P0", "P1", "P2", "WATCH"].includes(value));
  if (!requested.length) return json({ ok: false, error: "INVALID_PRIORITY_FILTER" }, 400);

  const rawLimit = Number(url.searchParams.get("limit") ?? 100);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, Math.floor(rawLimit))) : 100;
  const placeholders = requested.map(() => "?").join(",");
  let opportunities: Record<string, unknown>[];
  try {
    const rows = await auth.db.prepare(`
      SELECT id, external_id AS externalId, title, title_en AS titleEn, country, city,
        industry, stage, priority, score, confidence, project_value AS projectValue,
        addressable_value AS addressableValue, currency, funding_status AS fundingStatus,
        bid_deadline AS bidDeadline, summary, key_project_milestones AS keyProjectMilestones,
        news_and_updates AS newsAndUpdates, latest_news AS latestNews,
        solution_matches AS solutionMatches, source_name AS sourceName, source_url AS sourceUrl,
        updated_at AS updatedAt
      FROM opportunities
      WHERE priority IN (${placeholders})
      ORDER BY CASE priority WHEN 'P0' THEN 0 WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 ELSE 3 END, score DESC, updated_at DESC
      LIMIT ?
    `).bind(...requested, limit).all<Record<string, unknown>>();
    opportunities = rows.results ?? [];
  } catch {
    return json({ ok: false, error: "OPPORTUNITY_QUERY_FAILED" }, 500);
  }
  let evidenceRows: readonly (readonly [string, Record<string, unknown>[]])[];
  try {
    evidenceRows = await Promise.all(opportunities.map(async opportunity => {
      const result = await auth.db.prepare(`
        SELECT kind, excerpt, source_url AS sourceUrl, collected_at AS collectedAt
        FROM evidence WHERE opportunity_id = ? ORDER BY collected_at DESC LIMIT 8
      `).bind(String(opportunity.id)).all<Record<string, unknown>>();
      return [String(opportunity.id), result.results ?? []] as const;
    }));
  } catch {
    return json({ ok: false, error: "EVIDENCE_QUERY_FAILED" }, 500);
  }

  const evidenceByOpportunity = new Map(evidenceRows);
  return json({
    ok: true,
    source: "production-d1",
    readOnlyFields: ["id", "title", "summary", "sourceUrl"],
    synchronizedFields: ["priority", "score"],
    writableField: "solution_matches",
    count: opportunities.length,
    opportunities: opportunities.map(opportunity => ({
      ...opportunity,
      evidence: evidenceByOpportunity.get(String(opportunity.id)) ?? [],
    })),
  });
}

export async function POST(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;

  return saveOpportunityAnalysis(request, auth);
}
