// Cloudflare Access only clears the cookie on the host where logout runs.
// Switching also clears the team SSO cookie before reopening the protected app.
export function logoutResponse(url: URL, team?: string) {
  const home = new URL("/", url);
  const logout = new URL("/cdn-cgi/access/logout", home);
  const domain = team?.replace(/^https:\/\//, "").replace(/\/$/, "");
  if (url.searchParams.get("mode") === "switch" && domain && /^[a-z0-9-]+\.cloudflareaccess\.com$/i.test(domain)) {
    const global = new URL("/cdn-cgi/access/logout", "https://" + domain);
    global.searchParams.set("returnTo", home.href);
    logout.searchParams.set("returnTo", global.href);
  } else {
    logout.searchParams.set("returnTo", home.href);
  }
  return new Response(null, {
    status: 302,
    headers: {
      Location: logout.href,
      "Cache-Control": "private, no-store",
      "Set-Cookie": "mssd_admin_link=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure",
    },
  });
}
