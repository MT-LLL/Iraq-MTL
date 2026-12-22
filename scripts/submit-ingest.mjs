import { setTimeout as wait } from "node:timers/promises";

// Retries reuse the exact submitted batch. Never retry credentials, invalid
// records, a conflicting run ID or a committed readback mismatch.
export async function submitIngest(endpoint, headers, payload, transport = fetch, sleep = wait) {
  if (!payload.runId) throw new Error("Collector run ID is required");
  const body = JSON.stringify(payload);
  const transient = new Set([408, 429, 502, 503, 504]);
  for (let attempt = 0; attempt < 3; attempt++) {
    let response, text;
    try {
      response = await transport(endpoint, {
        method: "POST",
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(60000),
      });
      text = await response.text();
    } catch {
      if (attempt === 2)
        throw new Error("Ingest request failed after three attempts. Check the run ID before resubmitting.");
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    if (transient.has(response.status) && attempt < 2) {
      const seconds = Number(response.headers.get("retry-after"));
      await sleep(Math.min(30000, Math.max(1000 * 2 ** attempt, Number.isFinite(seconds) ? seconds * 1000 : 0)));
      continue;
    }
    if (
      (response.status >= 300 && response.status < 400) ||
      [401, 403].includes(response.status) ||
      /^\s*</.test(text)
    ) {
      throw new Error(
        "Ingest API access failed. Check the endpoint, collector token and Cloudflare Access service credentials.",
      );
    }
    if (!response.ok) throw new Error("Ingest API returned HTTP " + response.status);
    let receipt;
    try {
      receipt = JSON.parse(text);
    } catch {
      throw new Error("Invalid ingest response");
    }
    if (
      receipt?.runId !== payload.runId ||
      receipt.ok !== true ||
      !["completed", "partial", "failed"].includes(receipt.status)
    ) {
      throw new Error("Ingest API did not confirm this batch");
    }
    if (receipt.status === "failed")
      throw new Error("Collection failed. The failure was recorded by the ingest API.");
    if (receipt.status === "partial")
      console.warn("::warning::Partial collection. Review the recorded scan before comparing results.");
    return receipt;
  }
}
