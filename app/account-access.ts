import { scopeOf, type AccessScope } from "./access-scope";

export const accountRoles = {
  psm: ["行业解决方案经理 (PSM)", "PSM"],
  partner: ["伙伴", "Partner"],
  huawei_admin: ["系统管理员", "System administrator"],
  huawei_cn: ["中方员工", "Internal staff (CN)"],
  huawei_local: ["本地员工", "Internal staff (local)"],
};
export const accountStates = {
  approved: ["已启用", "Active"],
  disabled: ["已停用", "Disabled"],
  pending: ["待审批", "Pending"],
  needs_info: ["待补充", "Information requested"],
};
export const accountEvents = {
  "registration.approved": ["批准申请", "Approved"],
  "registration.needs_info": ["退回补充", "Information requested"],
  "account.updated": ["调整权限", "Access changed"],
  "account.disabled": ["停用账号", "Disabled"],
  "account.enabled": ["启用账号", "Enabled"],
};
export type Grant = AccessScope & { identityType: string; status: string };
export type AccountEdit = Grant & { id: string; version: string; note: string };
export type AccountHistoryQuery = { userId?: string; action?: string; search: string; page: number };

type StoredGrant = { identityType: string; status: string; countryScope: string; industryScope: string };
export function grantOf(user: StoredGrant): Grant {
  return {
    identityType: user.identityType,
    status: user.status,
    ...(user.identityType === "psm" ? scopeOf(user) : { countryScope: [], industryScope: [] }),
  };
}

export function historyDetails(action: string, raw: string): { before?: Grant; after?: Grant; note?: string } {
  try {
    const data = JSON.parse(raw);
    if (data.v === 2) return { before: data.before, after: data.after, note: data.note };
    // Earlier decisions stored the role and optional PSM scope as JSON strings.
    if (typeof data.role === "string")
      return {
        after: grantOf({
          ...data,
          identityType: data.role,
          status: action === "registration.approved" ? "approved" : "needs_info",
        }),
      };
  } catch {
    /* Keep the decision visible even if the old details are unreadable. */
  }
  return {};
}
