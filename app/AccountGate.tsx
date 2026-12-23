"use client";

import { useEffect, useState } from "react";
import { getCurrentAccountState, submitRegistration } from "./actions";
import { GuideLink } from "./GuideLink";
import { useInterfaceLanguage } from "./InterfaceLanguage";
import { LanguageSwitch } from "./LanguageSwitch";
import { LogoutButton } from "./LogoutButton";
import { ScopeFields } from "./ScopeFields";
import { validScope, type AccessScope } from "./access-scope";

export type AppProfile = {
  id: string;
  name: string;
  organization: string;
  identityType: string;
  status: string;
} & Partial<AccessScope>;
const PLATFORM_ZH = "伊拉克代表处面向伙伴MTL营销作战平台";
const PLATFORM_EN = "IRAQ PARTNER MTL MARKETING WAR-ROOM";

export function AccountGate({
  authUser,
  profile,
}: {
  authUser: { name: string; email: string };
  profile: AppProfile | null;
}) {
  const [lang, setLang] = useInterfaceLanguage();
  const zh = lang === "zh";
  const t = (chinese: string, english: string) => (zh ? chinese : english);
  const languageMenu = <LanguageSwitch label={t("界面语言", "Language")} value={lang} onChange={setLang} />;
  const [name, setName] = useState(profile?.name || (authUser.name === authUser.email ? "" : authUser.name));
  const [organization, setOrganization] = useState(
    profile?.organization || (/@huawei\.com$/i.test(authUser.email) ? "Huawei" : ""),
  );
  const [phone, setPhone] = useState("");
  const [identityType, setIdentityType] = useState<"partner" | "psm" | "huawei_admin">(
    profile?.identityType === "partner" || profile?.identityType === "huawei_admin" ? profile.identityType : "psm",
  );
  const [scope, setScope] = useState<AccessScope>({
    countryScope: profile?.countryScope ?? [],
    industryScope: profile?.industryScope ?? [],
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<"profile" | "scope" | "request" | null>(null);
  const messages = {
    profile: t("请填写姓名和组织", "Enter your name and organization."),
    scope: t("请至少选择一个负责国家和一个行业", "Select at least one country and one industry."),
    request: t("提交失败，请检查申请资料后重试", "We couldn’t submit your request. Check your details and try again."),
  };
  useEffect(() => {
    if (profile?.status !== "pending") return;
    const timer = window.setInterval(() => {
      if (!document.hidden)
        void getCurrentAccountState()
          .then((state) => {
            if (state.profile?.status !== "pending") window.location.reload();
          })
          .catch(() => undefined);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [profile?.status]);

  if (profile?.status === "approved") return null;
  if (!authUser.email || (profile && profile.status !== "needs_info"))
    return (
      <div className="account-screen" lang={lang}>
        <div className="account-card pending-card">
          <div className="gate-header">
            <span className="account-logo">MT</span>
            {languageMenu}
          </div>
          <div className="gate-help"><GuideLink lang={lang} /></div>
          <small>{PLATFORM_EN}</small>
          <h1>
            {!authUser.email
              ? t("需要先完成访问身份认证", "Sign in to continue")
              : profile?.status === "pending"
                ? t("账户等待管理员确认", "Your request is awaiting approval")
                : t("账号暂不可用", "Account unavailable")}
          </h1>
          <p>{authUser.email}</p>
          {profile?.status === "pending" && (
            <p>
              {t(
                "审批通过后本页会自动刷新。您也可以使用其他账号登录。",
                "This page refreshes automatically after approval. You can also sign in with another account.",
              )}
            </p>
          )}
          <a className="primary" href="./">
            {authUser.email ? t("刷新状态", "Check status") : t("重新登录", "Sign in again")}
          </a>
          <LogoutButton lang={lang} />
        </div>
      </div>
    );

  const submit = async () => {
    if (!name.trim() || !organization.trim()) {
      setError("profile");
      return;
    }
    if (identityType === "psm" && !validScope(scope)) {
      setError("scope");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await submitRegistration({ name, organization, phone, identityType, ...scope });
      window.location.reload();
    } catch {
      setError("request");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="account-screen access-screen" lang={lang}>
      <div className="account-splash">
        <span>IRAQ · MTL</span>
        <h1>
          {t("项目分发与", "Lead distribution")}
          <br />
          <em>{t("伙伴协同", "Partner collaboration")}</em>
        </h1>
        <p>
          {t(
            "选择您在项目中的角色。管理员将核对申请身份及负责范围。",
            "Choose your role. An administrator will review your request and the scope of your access.",
          )}
        </p>
        <div>
          <i />
          {t("邮箱验证码已完成身份认证", "Email verified")}
        </div>
      </div>
      <div className="account-card registration-card">
        {languageMenu}
        <small>
          {profile
            ? t("申请已退回，请补充资料", "Please update your details and resubmit")
            : t("首次使用 · 完善账户", "New account · Complete your profile")}
        </small>
        <h2>{zh ? <>注册{PLATFORM_ZH}</> : "Register for Iraq Partner MTL"}</h2>
        <p>{authUser.email}</p>
        <div className="gate-tools">
          <GuideLink lang={lang} />
          <LogoutButton lang={lang} />
        </div>
        <div className="registration-flow">
          <span className="done">
            1<i>✓</i>
            {t("邮箱认证", "Email verified")}
          </span>
          <span className="active">
            2<i>…</i>
            {t("填写资料", "Your details")}
          </span>
          <span>
            3<i>○</i>
            {t("管理员审批", "Admin review")}
          </span>
          <span>
            4<i>○</i>
            {t("正式进入", "Access granted")}
          </span>
        </div>
        <label>
          {t("姓名", "Full name")}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("请输入真实姓名", "Enter your full name")}
          />
        </label>
        <label>
          {t("手机号码（选填）", "Phone (optional)")}
          <input value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label>
          {t("组织", "Organization")}
          <input
            value={organization}
            onChange={(e) => setOrganization(e.target.value)}
            placeholder={t("华为或伙伴公司名称", "Huawei or partner company")}
          />
        </label>
        <label>
          {t("申请身份", "Requested role")}
          <select value={identityType} onChange={(e) => setIdentityType(e.target.value as typeof identityType)}>
            <option value="psm">{t("PSM · 行业解决方案经理", "PSM · Industry Solution Manager")}</option>
            <option value="huawei_admin">{t("系统管理员", "System administrator")}</option>
            <option value="partner">{t("伙伴", "Partner")}</option>
          </select>
        </label>
        {identityType === "psm" && <ScopeFields zh={zh} value={scope} change={setScope} />}
        <div className="registration-note">
          {identityType === "psm"
            ? t(
                "审批通过后可查看授权范围内分发给您的项目、导出数据并跟进伙伴反馈。",
                "Once approved, you can view and export projects assigned to you in your approved countries and industries, and track partner feedback.",
              )
            : identityType === "huawei_admin"
              ? t(
                  "系统管理员可查看全部业务数据并审批账号。此申请需由现有管理员审核。",
                  "Administrators can view all business data and approve accounts. An existing administrator must approve your request.",
                )
              : t(
                  "伙伴账号可访问已公开的伙伴项目资料。",
                  "Partners can view project information published for partners.",
                )}
        </div>
        {error && (
          <div className="form-error" role="alert">
            {messages[error]}
          </div>
        )}
        <button className="primary" disabled={submitting} onClick={submit}>
          {submitting ? t("正在提交…", "Submitting…") : t("提交注册申请 →", "Submit request →")}
        </button>
      </div>
    </div>
  );
}
