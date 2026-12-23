"use client";

export function LogoutButton({ lang = "zh" }: { lang?: "zh" | "en" }) {
  return (
    <div className="session-links">
      <a className="sidebar-logout" href="/signout-with-chatgpt?mode=switch">
        {lang === "zh" ? "切换账号" : "Switch account"}
      </a>
      <a className="sidebar-logout" href="/signout-with-chatgpt">
        {lang === "zh" ? "退出登录" : "Sign out"}
      </a>
    </div>
  );
}
