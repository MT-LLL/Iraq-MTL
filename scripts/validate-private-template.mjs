import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";

export function validatePrivateTemplate(templateWorkbook) {
  const templateZip = unzipSync(new Uint8Array(templateWorkbook));
  const workbookXml = strFromU8(templateZip["xl/workbook.xml"]);
  const dataImportSheetXml = strFromU8(templateZip["xl/worksheets/sheet2.xml"]);
  const sheetRelsXml = strFromU8(templateZip["xl/worksheets/_rels/sheet2.xml.rels"]);
  assert.match(workbookXml, /<sheet name="Template Description"/);
  assert.match(workbookXml, /<sheet name="Data Import"/);
  assert.match(workbookXml, /<sheet name="Option"[^>]*state="hidden"/);
  assert.match(dataImportSheetXml, /<dimension ref="A1:AD500"/);
  assert.match(dataImportSheetXml, /<row r="1"[^>]*ht="75\.5"/);
  assert.match(dataImportSheetXml, /<dataValidations count="8"/);
  assert.match(dataImportSheetXml, /<formula1>Country_Region<\/formula1>/);
  assert.match(dataImportSheetXml, /<formula1>IndustryL1显示名称<\/formula1>/);
  assert.match(dataImportSheetXml, /<formula1>Response_Collection_Platform<\/formula1>/);
  assert.match(dataImportSheetXml, /<xm:sqref>H2:H1048576<\/xm:sqref>/);
  assert.match(sheetRelsXml, /comments1\.xml/);
}
