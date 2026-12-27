import { internalPartnerDirectory } from "./internal-resources";
import { getDb } from "../db";
import { readPsmDirectory } from "./psm-directory-server";
import { industryDispatchDirectory, partnerDirectory } from "./data";
import { PsmConsole } from "./PsmConsole";
import { OpsConsole } from "./OpsConsole";
import { AccountGate } from "./AccountGate";
import { PartnerPortal } from "./PartnerPortal";
import { getNotificationConfiguration } from "./notifications";
import { getPsmWorkspace, getCurrentAccountState, getLatestOpportunityRefreshAt, getCollaborationActivity, getLeadDistributions, getManualOpportunities, getOpportunityTracking, getPartnerShareableOpportunities, getPushJobs, getSourceScanRunCount, getSourceScanRuns } from "./actions";
export const dynamic = "force-dynamic";

function Unavailable() {
  return <main className="account-screen"><section className="account-card" role="alert">
    <h2>暂时无法读取数据</h2>
    <p>请稍后重新加载。Data is temporarily unavailable. Please retry.</p>
    <a className="primary" href="./">重新加载 / Retry</a>
  </section></main>;
}

export default async function Home() {
  const missing = new Set<string>();
  async function safeDashboardLoad<T>(label: string, load: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await load();
    } catch {
      console.error("[MTL] Dashboard data unavailable", label);
      missing.add(label);
      return fallback;
    }
  }
  const accountState = await safeDashboardLoad("account", getCurrentAccountState, null);
  if (!accountState) return <Unavailable/>;
  if (accountState.pendingUnavailable) missing.add("approvals");
  if (!accountState.profile || accountState.profile.status !== "approved") {
    return <AccountGate authUser={accountState.authUser} profile={accountState.profile}/>;
  }

  if (accountState.profile.identityType === "psm") {
    const tasks = await safeDashboardLoad("psm", getPsmWorkspace, []);
    if (missing.has("psm")) return <Unavailable/>;
    return <PsmConsole profile={accountState.profile} initialTasks={tasks} initialNow={accountState.loadedAt} emailReady={getNotificationConfiguration().email}/>;
  }

  const [latestOpportunityRefreshAt, opportunityTracking] = await Promise.all([
    safeDashboardLoad("latest-refresh-time", () => getLatestOpportunityRefreshAt(), null),
    safeDashboardLoad("opportunity-tracking", () => getOpportunityTracking(), []),
  ]);

  if (!accountState.profile.identityType.startsWith("huawei_")) {
    const partnerApprovedD1Opportunities = await safeDashboardLoad("partner-opportunities", () => getPartnerShareableOpportunities(), []);
    if (missing.has("partner-opportunities")) return <Unavailable/>;
    return <PartnerPortal profile={accountState.profile} items={partnerApprovedD1Opportunities} latestOpportunityRefreshAt={latestOpportunityRefreshAt}/>;
  }

  if (missing.has("opportunity-tracking")) return <Unavailable/>;
  // Load and hydrate the D1 opportunity catalog once per dashboard request.
  // Lead distributions and push jobs reuse it instead of re-reading every
  // opportunity row and reparsing solution_matches multiple times.
  const manualOpportunities = await safeDashboardLoad("manual-opportunities", () => getManualOpportunities(), []);
  if (missing.has("manual-opportunities")) return <Unavailable/>;
  const profile = accountState.profile;
  const [directory, psmDirectory, leadDistributions, sourceScanRuns, sourceScanRunCount, pushJobs, collaborationActivity] = await Promise.all([
    safeDashboardLoad("partner-managers", () => internalPartnerDirectory(getDb()), partnerDirectory),
    safeDashboardLoad("dispatch-owners", () => readPsmDirectory(getDb(), profile.id, profile.identityType === "huawei_admin"), {version:"",people:[],owners:industryDispatchDirectory}),
    safeDashboardLoad("lead-distributions", () => getLeadDistributions(manualOpportunities), []),
    safeDashboardLoad("source-scan-runs", () => getSourceScanRuns(), []),
    safeDashboardLoad("source-scan-run-count", () => getSourceScanRunCount(), 0),
    safeDashboardLoad("push-jobs", () => getPushJobs(manualOpportunities), []),
    safeDashboardLoad("collaboration-activity", () => getCollaborationActivity(), []),
  ]);
  return <OpsConsole dispatchOwners={psmDirectory.owners} initialPsmDirectory={psmDirectory} initialNow={accountState.loadedAt} missingSections={[...missing]} directory={directory} initialProfile={accountState.profile} initialPending={accountState.pending} initialManualOpportunities={manualOpportunities} initialLeadDistributions={leadDistributions} initialSourceScanRuns={sourceScanRuns} initialSourceScanRunCount={sourceScanRunCount} initialPushJobs={pushJobs} initialCollaborationActivity={collaborationActivity} initialOpportunityTracking={opportunityTracking} latestOpportunityRefreshAt={latestOpportunityRefreshAt} deliveryStatus={getNotificationConfiguration()}/>;
}
