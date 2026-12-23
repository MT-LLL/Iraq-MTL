"use client";

import { useEffect, useState } from "react";
import { getCurrentAccountState, submitRegistration } from "./actions";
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
  const [message, setMessage] = useState("");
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
      <div className="account-screen">
        <div className="account-card pending-card">
          <span className="account-logo">MT</span>
          <small>{PLATFORM_EN}</small>
          <h1>
            {!authUser.email
              ? "需要先完成访问身份认证"
              : profile?.status === "pending"
                ? "账户等待管理员确认"
                : "账号暂不可用"}
          </h1>
          <p>{authUser.email}</p>
          {profile?.status === "pending" && <p>审批通过后本页会自动刷新。您也可以使用其他账号登录。</p>}
          <a className="primary" href="./">
            {authUser.email ? "刷新状态" : "重新登录"}
          </a>
          <LogoutButton />
        </div>
      </div>
    );

  const submit = async () => {
    if (!name.trim() || !organization.trim()) {
      setMessage("请填写姓名和组织");
      return;
    }
    if (identityType === "psm" && !validScope(scope)) {
      setMessage("请至少选择一个负责国家和一个行业");
      return;
    }
    setSubmitting(true);
    setMessage("");
    try {
      await submitRegistration({ name, organization, phone, identityType, ...scope });
      window.location.reload();
    } catch {
      setMessage("提交失败，请检查申请资料后重试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="account-screen access-screen">
      <div className="account-splash">
        <span>IRAQ · MTL</span>
        <h1>
          项目分发与
          <br />
          <em>伙伴协同</em>
        </h1>
        <p>选择您在项目中的角色。管理员将核对申请身份及负责范围。</p>
        <div>
          <i />
          邮箱验证码已完成身份认证
        </div>
      </div>
      <div className="account-card registration-card">
        <small>{profile ? "申请已退回，请补充资料" : "首次使用 · 完善账户"}</small>
        <h2>注册{PLATFORM_ZH}</h2>
        <p>{authUser.email}</p>
        <LogoutButton />
        <div className="registration-flow">
          <span className="done">
            1<i>✓</i>邮箱认证
          </span>
          <span className="active">
            2<i>…</i>填写资料
          </span>
          <span>
            3<i>○</i>管理员审批
          </span>
          <span>
            4<i>○</i>正式进入
          </span>
        </div>
        <label>
          姓名
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="请输入真实姓名" />
        </label>
        <label>
          手机号码（选填）
          <input value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label>
          组织
          <input
            value={organization}
            onChange={(e) => setOrganization(e.target.value)}
            placeholder="Huawei / Partner company"
          />
        </label>
        <label>
          申请身份
          <select value={identityType} onChange={(e) => setIdentityType(e.target.value as typeof identityType)}>
            <option value="psm">PSM · 行业解决方案经理</option>
            <option value="huawei_admin">系统管理员</option>
            <option value="partner">伙伴</option>
          </select>
        </label>
        {identityType === "psm" && <ScopeFields value={scope} change={setScope} />}
        <div className="registration-note">
          {identityType === "psm"
            ? "审批通过后可查看授权范围内分发给您的项目、导出数据并跟进伙伴反馈。"
            : identityType === "huawei_admin"
              ? "系统管理员可查看全部业务数据并审批账号。此申请需由现有管理员审核。"
              : "伙伴账号可访问已公开的伙伴项目资料。"}
        </div>
        {message && (
          <div className="form-error" role="alert">
            {message}
          </div>
        )}
        <button className="primary" disabled={submitting} onClick={submit}>
          {submitting ? "正在提交…" : "提交注册申请 →"}
        </button>
      </div>
    </div>
  );
}
