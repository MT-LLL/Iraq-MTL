import assert from "node:assert/strict";
import test from "node:test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { fixture } from "./local-runtime.mjs";

// Only synthetic workbook parts are used in the public test suite.
const sheetPath = "xl/worksheets/sheet2.xml";
const sample = zipSync({
  "xl/workbook.xml": strToU8('<workbook><sheets><sheet name="Data Import"/><sheet name="Option" state="hidden"/></sheets></workbook>'),
  [sheetPath]: strToU8(
    '<worksheet><sheetData><row r="1"><c r="A1"><v>Header</v></c></row>' +
    '<row r="2"><c r="A2" s="7"><v>Sample</v></c></row><row r="3"><c r="B3" s="40"/></row></sheetData>' +
    '<dataValidations count="8"/><hyperlinks><hyperlink ref="D2"/></hyperlinks></worksheet>',
  ),
  "xl/worksheets/sheet3.xml": strToU8("<worksheet>Options</worksheet>"),
});

async function prepare(t) {
  const { load, sql, actions, add } = fixture(t);
  add("first");
  const [item] = await actions.getManualOpportunities();
  const exporter = load("./app/response-import-template");
  const context = exporter.defaultResponseTemplateContext();
  const install = bytes => sql.prepare("INSERT OR REPLACE INTO internal_resources VALUES('response-template',?)")
    .run(Buffer.from(bytes).toString("base64"));
  return { exporter, context, item, sql, install };
}

test("Response export distinguishes missing, corrupt and inaccessible workbooks", async (t) => {
  const { exporter, context, item, install, sql } = await prepare(t);
  const run = () => exporter.createResponseTemplateXlsx([item], context);
  await assert.rejects(run, { reason: "unavailable" });
  install("invalid");
  await assert.rejects(run, { reason: "invalid" });
  install(sample);
  await assert.rejects(exporter.createResponseTemplateXlsx([item], context, new File([sample], "wrong.xlsx")), { reason: "local" });
  sql.exec("UPDATE users SET identity_type='partner'");
  await assert.rejects(run, { reason: "access" });
});

test("Response workbook preserves formatting and treats special characters as literal text", async (t) => {
  const { exporter, context, item, install } = await prepare(t);
  install(sample);
  item.titleEn = "A\u0003B $& <Bridge> $1 🚊";
  item.source = "https://demo.invalid/公告?a=1&b=2";
  item.contacts = [{ phone: "待核实", companyPhone: "电话： +123456789" }];
  const file = await exporter.createResponseTemplateXlsx([item], context);
  const zip = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const xml = strFromU8(zip[sheetPath]);
  assert.equal(xml.match(/<sheetData>/g).length, 1);
  assert.match(xml, /AB \$&amp; &lt;Bridge&gt; \$1 🚊/);
  assert.match(xml, /%E5%85%AC%E5%91%8A\?a=1&amp;b=2/);
  assert.match(xml, /<t>\+123456789<\/t>/);
  assert.match(xml, /<c r="A2" s="7"/);
  assert.match(xml, /<row r="3">/);
  assert.match(xml, /<dataValidations count="8"/);
  assert.doesNotMatch(xml, /Sample|hyperlink|待核实/);
  assert.equal(strFromU8(zip["xl/worksheets/sheet3.xml"]), "<worksheet>Options</worksheet>");
});

test("Response batches include every selected opportunity exactly once in selection order", async (t) => {
  const { exporter, context, item, install } = await prepare(t);
  install(sample);
  const items = Array.from({ length: 501 }, (_, i) => ({ ...item, id: "test-" + i }));
  const files = await exporter.createResponseTemplateXlsxFiles(items, context);
  assert.equal(files.length, 2);
  const batches = await Promise.all(files.map(async file => {
    const xml = strFromU8(unzipSync(new Uint8Array(await file.arrayBuffer()))[sheetPath]);
    return [...xml.matchAll(/<c r="T\d+"[^>]*><is><t>([^<]+)<\/t>/g)].map(match => match[1]);
  }));
  assert.deepEqual(batches.map(rows => rows.length), [499, 2]);
  assert.deepEqual(batches.flat(), items.map(row => row.id));
});

test("preview serves the pinned workbook only after approval and without a D1 resource migration", async (t) => {
  const { load, sql } = fixture(t, Buffer.from(sample).toString("base64"));
  sql.exec("DROP TABLE internal_resources");
  const { GET } = load("./app/api/response-template/route");
  const response = await GET();
  assert.equal(response.status, 200);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), sample);
  assert.match(response.headers.get("cache-control"), /private, no-store/);
  sql.exec("UPDATE users SET identity_type='partner'");
  assert.equal((await GET()).status, 403);
  sql.exec("UPDATE users SET identity_type='huawei_cn', status='pending'");
  assert.equal((await GET()).status, 403);
});
