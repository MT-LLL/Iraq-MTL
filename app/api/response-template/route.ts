import { getDb } from "../../../db";
import { getCurrentAccountState } from "../../actions";
import { internalResource } from "../../internal-resources";

export const dynamic = "force-dynamic";

export async function GET() {
  const { profile } = await getCurrentAccountState();
  const headers = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  if (profile?.status !== "approved" || !profile.identityType.startsWith("huawei_")) {
    return new Response("Forbidden", { status: 403, headers });
  }
  const workbook = await internalResource(getDb(), "response-template");
  if (!workbook) return new Response("Template not configured", { status: 503, headers });
  headers.set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  headers.set("Content-Disposition", 'attachment; filename="response-import-template.xlsx"');
  return new Response(
    Uint8Array.from(atob(workbook), (value) => value.charCodeAt(0)),
    { headers },
  );
}
