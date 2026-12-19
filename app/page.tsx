import { internalPartnerDirectory } from "./internal-resources";
import { getDb } from "../db";
import { partnerDirectory } from "./data";
import { OpsConsole } from "./OpsConsole";
import { AccountGate } from "./AccountGate";
import { PartnerPortal } from "./PartnerPortal";
import { getNotificationConfiguration } from "./notifications";
import { getCurrentAccountState, getLatestOpportunityRefreshAt, getCollaborationActivity, getLeadDistributions, getManualOpportunities, getOpportunityTracking, getPartnerShareableOpportunities, getPushJobs, getSourceScanRunCount, getSourceScanRuns } from "./actions";
export const dynamic = "force-dynamic";

async function safeDashboardLoad<T>(label: string, load: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await load();
  } catch (error) {
    console.error(`[MTL] Dashboard data unavailable (${label}):`, error);
    return fallback;
  }
}

export default async function Home() {
  const accountState = await getCurrentAccountState();
  if (!accountState.profile || accountState.profile.status !== "approved") {
    return <AccountGate authUser={accountState.authUser} profile={accountState.profile}/>;
  }

  const [latestOpportunityRefreshAt, opportunityTracking] = await Promise.all([
    safeDashboardLoad("latest-refresh-time", () => getLatestOpportunityRefreshAt(), null),
    safeDashboardLoad("opportunity-tracking", () => getOpportunityTracking(), []),
  ]);

  if (!accountState.profile.identityType.startsWith("huawei_")) {
    const partnerApprovedD1Opportunities = await safeDashboardLoad("partner-opportunities", () => getPartnerShareableOpportunities(), []);
    return <PartnerPortal profile={accountState.profile} items={partnerApprovedD1Opportunities} latestOpportunityRefreshAt={latestOpportunityRefreshAt}/>;
  }

  // Load and hydrate the D1 opportunity catalog once per dashboard request.
  // Lead distributions and push jobs reuse it instead of re-reading every
  // opportunity row and reparsing solution_matches multiple times.
  const manualOpportunities = await safeDashboardLoad("manual-opportunities", () => getManualOpportunities(), []);
  const [directory, leadDistributions, sourceScanRuns, sourceScanRunCount, pushJobs, collaborationActivity] = await Promise.all([
    safeDashboardLoad("partner-managers", () => internalPartnerDirectory(getDb()), partnerDirectory),
    safeDashboardLoad("lead-distributions", () => getLeadDistributions(manualOpportunities), []),
    safeDashboardLoad("source-scan-runs", () => getSourceScanRuns(), []),
    safeDashboardLoad("source-scan-run-count", () => getSourceScanRunCount(), 0),
    safeDashboardLoad("push-jobs", () => getPushJobs(manualOpportunities), []),
    safeDashboardLoad("collaboration-activity", () => getCollaborationActivity(), []),
  ]);
  return <OpsConsole directory={directory} authUser={accountState.authUser} initialProfile={accountState.profile} initialPending={accountState.pending} initialManualOpportunities={manualOpportunities} initialLeadDistributions={leadDistributions} initialSourceScanRuns={sourceScanRuns} initialSourceScanRunCount={sourceScanRunCount} initialPushJobs={pushJobs} initialCollaborationActivity={collaborationActivity} initialOpportunityTracking={opportunityTracking} latestOpportunityRefreshAt={latestOpportunityRefreshAt} deliveryStatus={getNotificationConfiguration()}/>;
}
