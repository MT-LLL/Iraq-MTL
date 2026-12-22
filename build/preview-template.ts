import { createHash } from "node:crypto";
import { responseTemplateSha256 } from "../app/response-template-version";

// This preview shares the D1 binding with production. Until cutover, obtain
// the existing workbook from the current base branch at build time only.
// Never use a historical commit, forward credentials, or publish a static asset.
export async function previewTemplate() {
  if (process.env.WORKERS_CI_BRANCH !== "codex/phase-one-data-integrity") return "";
  try {
    const source = "https://raw.githubusercontent.com/MT-LLL/Iraq-MTL/main/public/templates/response-import-template-202605.xlsx";
    const response = await fetch(source, {
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if (response.ok) {
      const bytes = Buffer.from(await response.arrayBuffer());
      if (createHash("sha256").update(bytes).digest("hex") === responseTemplateSha256) {
        console.info("Verified Response 202605 for the branch preview server.");
        return bytes.toString("base64");
      }
    }
  } catch {
    // Offline builds and private repositories can still use D1 or local selection.
  }
  console.warn("Preview workbook unavailable. Using the configured D1 template or local selection.");
  return "";
}
