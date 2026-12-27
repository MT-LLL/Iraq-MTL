"use client";

import { useState } from "react";
import type { IndustryDispatchOwner } from "./data";
import { importIndustryDirectory } from "./actions";
import { readIndustryDirectory, regionNames } from "./industry-routes";

export function IndustryDirectory({ owners, zh, admin, manage, industryLabel, onImported }: {
  owners: IndustryDispatchOwner[];
  zh: boolean;
  admin: boolean;
  manage?: () => void;
  industryLabel: (industry: string) => string;
  onImported: (owners: IndustryDispatchOwner[]) => void;
}) {
  const [preview, setPreview] = useState<{ raw: string; owners: IndustryDispatchOwner[] }>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const directory = preview?.owners ?? owners;
  const routes = directory.flatMap(owner => owner.routes ?? []);
  const people = new Set(routes.map(route => route.email.toLowerCase())).size;
  const partners = new Set(routes.flatMap(route => route.partners.map(name => name.toLowerCase()))).size;
  const unassigned = directory.filter(owner => !owner.routes?.length);
  const invalid = zh ? "请检查 JSON 文件中的地区、行业、伙伴及负责人信息。" : "Check the regions, industries, partners and contacts in the JSON file.";

  async function selectFile(file: File) {
    setBusy(true);
    setMessage("");
    try {
      if (file.size > 65536) throw new Error("FILE_TOO_LARGE");
      const raw = await file.text();
      setPreview({ raw, owners: readIndustryDirectory(raw) });
    } catch {
      setMessage(invalid);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!preview || busy) return;
    setBusy(true);
    try {
      const result = await importIndustryDirectory(preview.raw);
      if (result.ok) {
        onImported(preview.owners);
        setPreview(undefined);
        setMessage(zh ? "目录已保存" : "Directory saved");
      } else {
        setMessage(result.error === "invalid" ? invalid : zh ? "目录已存在，请刷新页面。" : "Directory already exists. Refresh the page.");
      }
    } catch {
      setMessage(zh ? "保存失败，请刷新后重试。" : "Could not save. Refresh and try again.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel dispatch-directory-panel">
    <div className="panel-head">
      <div>
        <span className="section-kicker">OWNER DIRECTORY</span>
        <h2>{zh ? "行业责任人目录" : "Industry owner directory"}</h2>
        <span>{zh ? `${people} 位负责人 · ${partners} 家伙伴 · ${unassigned.length} 个行业待补充`
          : `${people} owners · ${partners} partners · ${unassigned.length} unassigned industries`}</span>
      </div>
      {manage && <button className="primary" type="button" onClick={() => manage()}>{zh ? "管理 PSM 清单" : "Manage PSMs"}</button>}
      {admin && !owners.some(owner => owner.routes?.length) && <div className="directory-import">
        {preview ? <>
          <strong>{zh ? "预览 · 尚未保存" : "Unsaved preview"}</strong>
          <button type="button" disabled={busy} onClick={() => { setPreview(undefined); setMessage(""); }}>{zh ? "取消" : "Cancel"}</button>
          <button className="primary" type="button" disabled={busy} onClick={save}>{zh ? "确认导入" : "Confirm import"}</button>
        </> : <label>{zh ? "导入内部名单（JSON）" : "Import private directory (JSON)"}
          <input type="file" accept=".json,application/json" disabled={busy} onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void selectFile(file);
          }}/>
        </label>}
      </div>}
      {message && <span role="status">{message}</span>}
    </div>
    <div className="dispatch-directory-grid">
      {directory.filter(owner => owner.routes?.length).map(owner => <div key={owner.id}>
        <strong>{industryLabel(owner.industry)}</strong>
        {owner.routes?.map(route => <section key={JSON.stringify([route.region, route.partners])} className="directory-region">
          <span>{zh ? regionNames[route.region] : route.region}</span>
          <p>{route.partners.join(zh ? "、" : ", ")}</p>
          <div>{route.name} {route.employeeId && <small>{route.employeeId}</small>}</div>
          <em>{route.email}</em>
        </section>)}
      </div>)}
      {unassigned.map(owner => <div key={owner.id}>
        <strong>{industryLabel(owner.industry)}</strong>
        <small>{zh ? "待补充" : "Unassigned"}</small>
      </div>)}
    </div>
  </section>;
}
