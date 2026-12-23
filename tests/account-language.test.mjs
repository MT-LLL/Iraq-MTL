import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fixture } from "./local-runtime.mjs";

test("explicit interface language overrides browser preferences on the next request", (t) => {
  const { preferredLanguage } = fixture(t).load("./app/interface-language");
  assert.equal(preferredLanguage("en", "zh-CN"), "en");
  assert.equal(preferredLanguage("zh", "en-GB"), "zh");
  assert.equal(preferredLanguage("invalid", "zh-Hant;q=0.2, en;q=0.8"), "en");
  assert.equal(preferredLanguage(undefined, "zh-CN,zh;q=0.9,en;q=0.7"), "zh");
  assert.equal(preferredLanguage(undefined, "ar-IQ,ar;q=0.9"), "en");
  assert.equal(preferredLanguage(undefined, null), "zh");
});

test("account entry, registration, review and retry render the selected language on the server", (t) => {
  const { load } = fixture(t);
  const { AccountGate } = load("./app/AccountGate");
  const { LanguageProvider } = load("./app/InterfaceLanguage");
  const render = (language, profile, email = "applicant@example.invalid") =>
    renderToStaticMarkup(
      createElement(
        LanguageProvider,
        { language },
        createElement(AccountGate, { profile, authUser: { name: "", email } }),
      ),
    );
  const registration = render("en", null);
  for (const label of [
    "Register for Iraq Partner MTL",
    "Industry Solution Manager",
    "System administrator",
    "Partner",
    "Countries",
    "Industries",
    "Iraq",
    "Education",
    "Submit request",
    "Switch account",
    "Sign out",
  ])
    assert.ok(registration.includes(label), label);
  assert.match(render("zh", null), /提交注册申请/);
  assert.match(render("zh", { status: "pending" }), /账户等待管理员确认/);
  for (const [html, text] of [
    [registration, "Full name"],
    [render("en", null, ""), "Sign in again"],
    [render("en", { status: "needs_info", identityType: "huawei_admin" }), "An existing administrator"],
    [render("en", { status: "needs_info", identityType: "partner" }), "Partners can view"],
    [render("en", { status: "pending" }), "Your request is awaiting approval"],
    [render("en", { status: "disabled" }), "Account unavailable"],
  ]) {
    assert.ok(html.includes(text), text);
    assert.match(html, /aria-pressed="true">English/);
    assert.doesNotMatch(html.replaceAll("中文", ""), /\p{Script=Han}/u);
  }
});
