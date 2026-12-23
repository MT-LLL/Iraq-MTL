import { getDb } from "../../../db";
import { getCurrentAccountState } from "../../actions";
import { internalResource } from "../../internal-resources";

// Defined only for the server build. The browser must always pass the auth check.
declare const __PREVIEW_RESPONSE_XLSX__: string | undefined;

export const dynamic = "force-dynamic";

export async function GET() {
  const { profile } = await getCurrentAccountState();
  const headers = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  if (profile?.status !== "approved" || (!profile.identityType.startsWith("huawei_") && profile.identityType !== "psm")) {
    return new Response("Forbidden", { status: 403, headers });
  }
  const preview = typeof __PREVIEW_RESPONSE_XLSX__ === "string" ? __PREVIEW_RESPONSE_XLSX__ : "";
  const workbook = preview || await internalResource(getDb(), "response-template");
  if (!workbook) return new Response("Template not configured", { status: 503, headers });
  headers.set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  headers.set("Content-Disposition", 'attachment; filename="response-import-template.xlsx"');
  return new Response(
    Uint8Array.from(atob(workbook), (value) => value.charCodeAt(0)),
    { headers },
  );
}
