import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fixture } from "./local-runtime.mjs";

test("registration and account status pages open the localized guide in a separate tab", (t) => {
  const { load } = fixture(t);
  const { AccountGate } = load("./app/AccountGate");
  const { LanguageProvider } = load("./app/InterfaceLanguage");
  for (const language of ["zh", "en"]) {
    const label = language === "zh" ? "使用指导书" : "User guide";
    for (const status of [null, "needs_info", "pending", "disabled", "signed_out"]) {
      const profile = status ? { status } : null;
      const authUser = { name: "", email: status === "signed_out" ? "" : "user@example.invalid" };
      const html = renderToStaticMarkup(
        createElement(LanguageProvider, { language }, createElement(AccountGate, { profile, authUser })),
      );
      assert.ok(html.includes(`href="/guides/${language}/" target="_blank" rel="noopener noreferrer"`));
      assert.ok(html.includes(`${label}</a>`));
    }
  }
});

test("both published guides include chapter links, a language switch and a downloadable PDF", () => {
  const assets = "dist/client/guides";
  const chapters = ["access", "dispatch", "collaboration", "partner", "admin", "operations", "support"];
  for (const language of ["zh", "en"]) {
    const html = readFileSync(`${assets}/${language}/index.html`, "utf8");
    assert.ok(html.includes(`href="../${language === "zh" ? "en" : "zh"}/"`));
    for (const chapter of chapters) {
      assert.ok(html.includes(`href="#${chapter}"`));
      assert.ok(html.includes(`id="${chapter}"`));
    }
    const filename = `mtl-${language}.pdf`;
    assert.ok(html.includes(`href="../${filename}" download`));
    const pdf = readFileSync(`${assets}/${filename}`);
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  }
});
