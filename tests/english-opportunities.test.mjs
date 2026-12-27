import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { fixture } from "./local-runtime.mjs";

const han = /\p{Script=Han}/u;
const period = ["2026-11-30", "2026-12-06"];
const id = "MEED-IQ-376";
function setup(t) {
  const local = fixture(t);
  local.add(id);
  const analysis = {
    fitScore: 89,
    priority: "P1",
    analyzedAt: "2026-12-04T08:00:00Z",
    demandSummary: "仅供内部使用的中文判断",
    scoreRationale: "资金状态未核实",
    recommendedHuaweiSolutions: ["华为云 Stack / 混合云 / 私有云 / 云平台"],
    risks: ["资金状态未核实"],
    nextActions: ["完成方案匹配与伙伴进入路径复核"],
    evidence: ["来源链接待补充"],
    bilingualAnalysis: {
      en: {
        demandSummary: "Internal analysis of campus access.",
        scoreRationale: "  ",
        recommendedHuaweiSolutions: [],
      },
    },
  };
  local.sql
    .prepare(
      `UPDATE opportunities SET title='学校网络改造', title_en='Campus network upgrade',
    country='伊拉克', city='巴格达', industry='教育', stage='公开招标', funding_status='MEED待核实',
    source_name='MEED Projects', summary='Campus networking and data center equipment.',
    key_project_milestones=?,news_and_updates='资金状态未核实',latest_news='公开招标',solution_matches=?`,
    )
    .run(
      JSON.stringify([{ date: "2027年2月3日", title: "公开招标", description: "待确认" }]),
      JSON.stringify({ opportunityAnalysis: analysis }),
    );
  local.sql
    .prepare(
      `INSERT INTO opportunity_contacts(id,opportunity_id,role,company,name,title,email,source,updated_at)
    VALUES ('one',?,'项目业主','Campus','Alex','采购经理','buyer@domain.invalid','政府官网',1)`,
    )
    .run(id);
  return local;
}

test("all catalogue projects and generated product combinations have English display values", (t) => {
  const { load } = fixture(t);
  const { opportunities, huaweiOfficialSolutionCatalog } = load("./app/data");
  const { opportunityDetails, localText, untranslated } = load("./app/localization");
  const { weeklyReportOpportunityView } = load("./app/reports");
  for (const item of opportunities) {
    const view = opportunityDetails(item, "en");
    const fields = [
      view.title,
      view.country,
      view.city,
      view.industry,
      view.stage,
      view.funding,
      view.updated,
      view.owner,
      view.summary,
      view.solutions,
      view.actions,
      view.evidence,
      view.scoreParts,
      view.competitors,
      weeklyReportOpportunityView(item, "en"),
    ];
    assert.doesNotMatch(JSON.stringify(fields), han, item.id);
    assert.ok(!JSON.stringify(fields).includes(untranslated), item.id);
    assert.equal(opportunityDetails(item, "zh").summary, item.summary);
  }
  for (const category of huaweiOfficialSolutionCatalog) {
    for (const value of [
      category.category,
      ...category.productFamilies,
      ...category.keywords,
      category.productFamilies.slice(0, 4).join(" / "),
    ]) {
      const translated = localText("en", value, "");
      assert.ok(translated, value);
      assert.doesNotMatch(translated, han);
    }
  }
});

test("English detail, scores and internal notification use the same bilingual fields without changing the original", async (t) => {
  const { load, actions } = setup(t);
  const { opportunityDetails } = load("./app/localization");
  const item = await actions.getInternalOpportunityDetail(id);
  const original = structuredClone(item);
  const view = opportunityDetails(item, "en");
  assert.equal(view.city, "Baghdad");
  assert.equal(view.opportunityAnalysis.scoreRationale, "Funding status unverified");
  assert.match(view.opportunityAnalysis.recommendedHuaweiSolutions[0], /Huawei Cloud Stack .*Private cloud/);
  assert.match(JSON.stringify(view.scoreParts), /Linked project contacts: 1/);
  assert.doesNotMatch(JSON.stringify(view.scoreParts), /translation unavailable/);
  assert.match(view.solutions[0].evidence, /Campus networking/);
  const page = load("./app/opportunity-detail/page").default;
  const html = renderToStaticMarkup(await page({ searchParams: { id, lang: "en" } }));
  const { buildContent } = load("./app/notifications");
  const mail = buildContent([item], "internal", "Admin", "en");
  for (const output of [html, mail.html, mail.text]) {
    assert.doesNotMatch(output, han);
    for (const phrase of [
      "Campus network upgrade",
      "Open tender",
      "Internal analysis of campus access.",
      "Procurement manager",
      "buyer@domain.invalid",
      "Huawei Cloud Stack",
    ]) {
      assert.ok(output.includes(phrase), phrase);
    }
  }
  assert.match(html, /2027-02-03/);
  assert.match(html, /lang=zh/);
  assert.match(html, /Review solution fit/);
  assert.match(html, /7 days/);
  assert.match(html, /Verify funding, technical specifications/);
  assert.match(html, /solution team/);
  const zh = renderToStaticMarkup(await page({ searchParams: { id, lang: "zh" } }));
  assert.match(zh, /学校网络改造/);
  assert.match(zh, /仅供内部使用的中文判断/);
  assert.match(zh, /采购经理/);
  assert.deepEqual(item, original);
});

test("weekly search, snapshots and both render formats use English, with partner restrictions intact", async (t) => {
  const { actions, load, sql } = setup(t);
  const { renderReport } = load("./app/report-render");
  const { partnerDeliveryBrief } = load("./app/partner-brief");
  const partner = partnerDeliveryBrief(await actions.getInternalOpportunityDetail(id), "en");
  assert.doesNotMatch(JSON.stringify(partner), han);
  assert.doesNotMatch(JSON.stringify(partner), /Internal analysis/);
  assert.match(JSON.stringify(partner), /Procurement manager/);
  for (const audience of ["internal", "partner"]) {
    for (const query of ["Iraq", "Baghdad", "Open tender", "Education"]) {
      const [match] = await actions.searchWeeklyReportOpportunities(query, audience, "en");
      assert.equal(match.id, id);
      assert.doesNotMatch(JSON.stringify(match), han);
    }
    const draft = await actions.getWeeklyReportSnapshot(...period, audience, "en");
    const [row] = draft.topOpportunities;
    assert.deepEqual(
      [row.country, row.industry, row.stage, row.deadline, row.value],
      ["Iraq", "Education", "Open tender", "TBA", "Not disclosed"],
    );
    const report = renderReport(draft, audience, "en");
    assert.doesNotMatch(JSON.stringify([draft, report]), han);
    if (audience === "partner") {
      assert.doesNotMatch(
        JSON.stringify([draft, report]),
        /Internal analysis|buyer@domain.invalid|Funding status unverified/,
      );
    } else {
      assert.match(row.contactSummary, /Procurement manager/);
      for (const body of [report.html, report.text]) {
        assert.match(body, /Internal analysis of campus access/);
        assert.match(body, /Huawei Cloud Stack/);
      }
      const saved = await actions.saveWeeklyReportSnapshot({
        weekStart: period[0],
        weekEnd: period[1],
        audience,
        language: "en",
        content: draft,
      });
      Object.assign(row, {
        country: "伊拉克",
        industry: "教育",
        stage: "公开招标",
        deadline: "待公布",
        solution: "鲲鹏 / 昇腾 / 通用计算",
        coreJudgment: "资金状态未核实",
      });
      const raw = JSON.stringify(draft);
      sql.prepare("UPDATE weekly_reports SET report_data=? WHERE id=?").run(raw, saved.id);
      const history = await actions.getWeeklyReportSnapshotById(saved.id);
      assert.doesNotMatch(JSON.stringify(history.snapshot), han);
      assert.match(renderReport(draft, audience, "en").html, /Kunpeng \/ Ascend/);
      assert.equal(
        sql.prepare("SELECT report_data FROM weekly_reports WHERE id=?").get(saved.id).report_data,
        raw,
      );
    }
  }
  const zh = await actions.getWeeklyReportSnapshot(...period, "internal", "zh");
  assert.equal(zh.topOpportunities[0].deadline, "待公布");
  assert.match(renderReport(zh, "internal", "zh").html, /仅供内部使用的中文判断/);
});

test("English fallbacks preserve names, independent source text and user edits", (t) => {
  const { load } = fixture(t);
  const { opportunityTitle, localizedAnalysis, localText, untranslated } = load("./app/localization");
  assert.equal(opportunityTitle({ title: "历史项目", titleEn: "历史项目", id }, "en"), "Project " + id);
  assert.equal(opportunityTitle({ title: "Original source", titleEn: "历史项目" }, "en"), "Original source");
  assert.equal(localText("en", "طلب عروض\nOriginal scope"), "طلب عروض\nOriginal scope");
  assert.equal(
    localText("en", "MEED原始导出暂未提供可用的项目背景/介绍字段。项目“示例”").includes("MEED export"),
    true,
  );
  assert.equal(
    localizedAnalysis({ demandSummary: "没有译文", risks: ["没有译文"] }, "en").demandSummary,
    untranslated,
  );
  const edit = "请尽快确认。保留备注。";
  const { displayReport, englishReviewFields } = load("./app/report-render");
  const row = { id, title: "Upgrade", owner: "李华", solution: "Network", coreJudgment: edit };
  const displayed = displayReport({ topOpportunities: [row], nextSteps: edit }, "en");
  assert.equal(displayed.topOpportunities[0].owner, "李华");
  assert.equal(displayed.topOpportunities[0].coreJudgment, edit);
  assert.equal(displayed.nextSteps, edit);
  assert.deepEqual(englishReviewFields(displayed), ["Project 1 core judgment", "Next steps"]);
  assert.deepEqual(
    englishReviewFields({ topOpportunities: [{ ...row, coreJudgment: "Contact the buyer." }] }),
    [],
  );
  const contact = load("./app/localization").contactDetails(
    { contacts: [{ name: "高", role: "业主", source: "政府官网" }], source: "Public notice" },
    "en",
  );
  assert.equal(contact.name, "高");
  assert.equal(contact.role, "Owner");
});
