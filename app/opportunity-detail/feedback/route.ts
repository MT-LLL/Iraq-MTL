import { submitPsmFeedback } from "../../actions";

// Both email and website submit via POST. Neither the note nor the form key
// belongs in a redirect, a query string or the browser history.
export async function POST(request: Request) {
  const data = await request.formData();
  const push = String(data.get("push") ?? "");
  const id = String(data.get("id") ?? "");
  const lang = data.get("lang") === "zh" ? "zh" : "en";
  const query = new URLSearchParams({ id, push, lang });
  try {
    const saved = await submitPsmFeedback({
      push, opportunityId: id, key: String(data.get("key") ?? ""), note: String(data.get("note") ?? ""),
    });
    query.set("saved", saved);
  } catch {
    query.set("retry", "1");
  }
  return new Response(null, { status: 303, headers: {
    Location: "/opportunity-detail?" + query.toString() + "#psm-feedback",
    "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
  } });
}
