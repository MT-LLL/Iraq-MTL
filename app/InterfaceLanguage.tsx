"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { languageCookie, type InterfaceLanguage } from "./interface-language";

const InitialLanguage = createContext<InterfaceLanguage>("zh");

export function LanguageProvider({ language, children }: { language: InterfaceLanguage; children: ReactNode }) {
  return <InitialLanguage.Provider value={language}>{children}</InitialLanguage.Provider>;
}

export function useInterfaceLanguage() {
  const initial = useContext(InitialLanguage);
  const [language, setLanguage] = useState(initial);
  function selectLanguage(next: InterfaceLanguage) {
    setLanguage(next);
    document.documentElement.lang = next === "zh" ? "zh-CN" : "en";
    try {
      document.cookie = `${languageCookie}=${next}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`;
    } catch {
      // The on-page toggle still works when the browser blocks cookies.
    }
  }
  return [language, selectLanguage] as const;
}
