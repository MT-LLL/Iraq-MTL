import { env } from "cloudflare:workers";
import { logoutResponse } from "../../worker/logout";

export function GET(request: Request) {
  return logoutResponse(new URL(request.url), (env as unknown as { CF_ACCESS_TEAM_DOMAIN?: string }).CF_ACCESS_TEAM_DOMAIN);
}
