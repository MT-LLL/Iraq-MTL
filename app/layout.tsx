import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { LanguageProvider } from "./InterfaceLanguage";
import { languageCookie, preferredLanguage } from "./interface-language";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host?.includes("localhost") ? "http" : "https");
  const imageUrl = host ? `${protocol}://${host}/og.png` : undefined;
  const description = "面向伊拉克代表处伙伴营销作战的线索、物料、活动与销售协同平台";

  return {
    title: "伊拉克代表处面向伙伴MTL营销作战平台 | Iraq Partner MTL Marketing War-room",
    description,
    generator: "Iraq MTL V2.0",
    icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
    openGraph: {
      title: "伊拉克代表处面向伙伴MTL营销作战平台 | Iraq Partner MTL Marketing War-room",
      description,
      type: "website",
      images: imageUrl ? [{ url: imageUrl, width: 1731, height: 909, alt: "伊拉克代表处面向伙伴MTL营销作战平台" }] : undefined,
    },
    twitter: {
      card: "summary_large_image",
      title: "伊拉克代表处面向伙伴MTL营销作战平台 | Iraq Partner MTL Marketing War-room",
      description,
      images: imageUrl ? [imageUrl] : undefined,
    },
  };
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [jar, request] = await Promise.all([cookies(), headers()]);
  const language = preferredLanguage(jar.get(languageCookie)?.value, request.get("accept-language"));
  return <html lang={language === "zh" ? "zh-CN" : "en"}><body><script dangerouslySetInnerHTML={{__html:"window.addEventListener('pageshow',function(e){if(e.persisted)location.reload()})"}}/><LanguageProvider language={language}>{children}</LanguageProvider></body></html>;
}
