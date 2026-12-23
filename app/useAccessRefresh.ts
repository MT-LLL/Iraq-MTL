"use client";

import { useEffect } from "react";
import type { AppProfile } from "./AccountGate";
import { getSessionAccess } from "./actions";

// Server actions check the live grant independently. Refresh already open
// workspaces as well, so a changed role or scope replaces the rendered data.
export function useAccessRefresh(profile: AppProfile) {
  useEffect(() => {
    let active = true;
    let busy = false;
    const check = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const next = await getSessionAccess();
        if (!active) return;
        if (
          !next ||
          next.id !== profile.id ||
          next.status !== profile.status ||
          next.identityType !== profile.identityType ||
          (next.identityType === "psm" &&
            (JSON.stringify(next.countryScope) !== JSON.stringify(profile.countryScope) ||
              JSON.stringify(next.industryScope) !== JSON.stringify(profile.industryScope)))
        ) {
          window.location.reload();
        }
      } catch {
        // A network failure is not a role change. Retry on the next tick.
      } finally {
        busy = false;
      }
    };
    const timer = window.setInterval(check, 30000);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [profile]);
}
