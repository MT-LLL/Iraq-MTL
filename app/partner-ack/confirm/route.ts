import { acknowledgePartnerPush } from "../../actions";

// Keep the feedback note out of URLs and browser history. The destination page
// displays success only if the confirmation is present in the database.
export async function POST(request: Request) {
  const data = await request.formData();
  const id = String(data.get("push") || "");
  const token = String(data.get("token") || "");
  const lang = data.get("lang") === "en" ? "en" : "zh";
  const path = new URLSearchParams({ push: id, token, lang });
  try {
    await acknowledgePartnerPush({ id, token, note: String(data.get("note") || "") });
  } catch {
    path.set("retry", "1");
  }
  return new Response(null, { status: 303, headers: {
    Location: "/partner-ack?" + path.toString(), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
  } });
}
