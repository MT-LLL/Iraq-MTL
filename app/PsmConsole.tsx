"use client";

import { useEffect, useRef, useState } from "react";
import {
  getPsmWorkspace,
  getPsmProjects,
  respondLeadDistribution,
  recordPush,
  type LeadDistributionView,
  type OpportunityTrackingView,
} from "./actions";
import { EPlusDialog } from "./EPlusDialog";
import { PsmArchiveDialog } from "./PsmArchiveDialog";
import { queueTasks, replaceDecision } from "./follow-up";
import { DispatchQueue, type Respond } from "./FollowUpPanel";
import { PartnersView, ExportModal, ShareModal } from "./OpsConsole";
import { useAccessRefresh } from "./useAccessRefresh";
import { GuideLink } from "./GuideLink";
import { useInterfaceLanguage } from "./InterfaceLanguage";
import { LogoutButton } from "./LogoutButton";
import { ReadingToggle } from "./ReadingToggle";
import { markets, sectors } from "./access-scope";
import type { AppProfile } from "./AccountGate";
import type { Opportunity } from "./data";

type Props = {
  profile: AppProfile;
  initialTasks: LeadDistributionView[];
  initialNow: number;
  emailReady: boolean;
};

export function PsmConsole({ profile, initialTasks, initialNow, emailReady }: Props) {
  useAccessRefresh(profile);
  const [lang, setLang] = useInterfaceLanguage();
  const zh = lang === "zh";
  const [partners, setPartners] = useState(false);
  const [tasks, setTasks] = useState(initialTasks);
  const [now, setNow] = useState(initialNow);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<{ share: boolean; items: Opportunity[] } | null>(null);
  const [finish, setFinish] = useState<{ task: LeadDistributionView; status: "archived" | "eplus" }>();
  const [toast, setToast] = useState("");
  const request = useRef(0);
  const labels: Record<string, string> = { ...markets, ...sectors };
  const scope = [...(profile.countryScope ?? []), ...(profile.industryScope ?? [])];
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    let stopped = false;
    const refresh = async () => {
      if (document.hidden) return;
      const current = ++request.current;
      try {
        const next = await getPsmWorkspace();
        if (!stopped && request.current === current) {
          setTasks(next);
          setNow(Date.now());
        }
      } catch {
        if (!stopped && request.current === current)
          setToast(zh ? "刷新失败，请重新登录或重试。" : "Refresh failed. Sign in again or retry.");
      }
    };
    const timer = window.setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [zh]);

  const respond: Respond = async (task, decision, note) => {
    try {
      const result = await respondLeadDistribution({
        id: task.id,
        opportunityId: task.opportunityIds[0],
        decision,
        note,
      });
      request.current++;
      if (result.ok) {
        setTasks((prev) => replaceDecision(prev, result.distribution));
        setToast(zh ? "当前线索已更新" : "Lead updated");
      } else {
        setTasks(await getPsmWorkspace());
        setToast(zh ? "分发记录已变更，已刷新" : "Assignment changed. Queue refreshed.");
      }
    } catch {
      setToast(zh ? "提交未完成，请刷新确认。" : "Could not submit. Refresh to check.");
    }
  };
  async function open(ids: string[], share = false) {
    if (busy) return;
    setBusy(true);
    try {
      const items = await getPsmProjects(ids);
      if (items.length !== ids.length) throw new Error("MISSING");
      setModal({ share, items });
    } catch {
      setToast(
        zh ? "无法读取这些项目，请刷新并核对授权范围。" : "Cannot load projects. Refresh and check access.",
      );
    } finally {
      setBusy(false);
    }
  }
  function finished(row: OpportunityTrackingView) {
    request.current++;
    setTasks((prev) => queueTasks(prev, new Map([[row.opportunityId, row]])));
    setFinish(undefined);
    setToast(
      row.status === "eplus"
        ? zh
          ? "线索已转 ePlus"
          : "Lead converted to ePlus"
        : zh
          ? "线索已归档"
          : "Lead archived",
    );
  }
  const close = () => setModal(null);
  return (
    <main className="psm-workspace">
      <header className="psm-bar">
        <strong>
          MTL <span>/ PSM</span>
        </strong>
        <div>{profile.name}</div>
        <button onClick={() => setLang(zh ? "en" : "zh")}>{zh ? "English" : "中文"}</button>
        <GuideLink lang={lang} />
        <ReadingToggle lang={lang} />
        <LogoutButton lang={lang} />
      </header>
      <div className="psm-content">
        <nav aria-label={zh ? "我的工作台" : "My workspace"}>
          <button aria-pressed={!partners} onClick={() => setPartners(false)}>
            {zh ? "线索分发" : "Lead distribution"}
          </button>
          <button aria-pressed={partners} onClick={() => setPartners(true)}>
            {zh ? "伙伴协同" : "Partner collaboration"}
          </button>
        </nav>
        <p className="psm-scope">
          {zh ? "我的负责范围" : "My scope"}
          {scope.map((key) => (
            <span key={key}>{zh ? labels[key] : key}</span>
          ))}
          {!scope.length && (zh ? " · 请联系管理员补充授权" : " · Contact an admin to request access")}
        </p>
        {partners ? (
          <PartnersView lang={lang} tracking={new Map()} />
        ) : (
          <DispatchQueue
            byProject
            tasks={tasks}
            lang={lang}
            now={now}
            respond={respond}
            target=""
            clear={() => {}}
            busy={busy}
            onExport={open}
            onFinish={(task, status) => setFinish({ task, status })}
            onShare={(id) => open([id], true)}
          />
        )}
      </div>
      {finish?.status === "archived" && (
        <PsmArchiveDialog task={finish.task} lang={lang} onSaved={finished} onClose={() => setFinish(undefined)} />
      )}
      {finish?.status === "eplus" && (
        <EPlusDialog
          lang={lang}
          distributionId={finish.task.id}
          item={{
            id: finish.task.opportunityIds[0],
            title: finish.task.opportunityTitles[0],
            titleEn: finish.task.opportunityTitles[0],
          }}
          onSaved={finished}
          onClose={() => setFinish(undefined)}
        />
      )}
      {toast && (
        <div className="psm-toast" role="status">
          {toast}
        </div>
      )}
      {modal &&
        (modal.share ? (
          <ShareModal
            items={modal.items}
            lang={lang}
            canInternal={false}
            deliveryStatus={{ email: emailReady, sms: false }}
            close={close}
            onConfigure={() => setToast(zh ? "请联系管理员配置邮箱" : "Contact your administrator")}
            onSend={async (_audience, _channel, recipient, language) => {
              try {
                const result = await recordPush({
                  audience: "partner",
                  channel: "email",
                  recipient,
                  lang: language,
                  opportunityIds: modal.items.map((item) => item.id),
                });
                if (!result.ok) {
                  setToast(zh ? "部分收件人发送失败" : "Some deliveries failed");
                  return result.failedRecipients;
                }
                close();
                setToast(zh ? "已发给伙伴" : "Sent to partner");
              } catch {
                setToast(zh ? "发送失败，请核对项目和收件人" : "Delivery failed. Check project and recipient.");
              }
            }}
          />
        ) : (
          <ExportModal lang={lang} items={modal.items} preselected canInternal close={close} onToast={setToast} />
        ))}
    </main>
  );
}
