// Local, offline conversion only. Never print contact data, upload inputs or execute SQL here.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { validatePrivateTemplate } from "./validate-private-template.mjs";

const [folder, output] = process.argv.slice(2);
if (!folder || !output?.endsWith(".private.sql"))
  throw new Error("Expected input folder and an unused .private.sql output path");
const read = (path) => readFile(join(folder, path));
const workbook = await read("public/templates/response-import-template-202605.xlsx");
validatePrivateTemplate(workbook);
const source = String(await read("app/data.ts"));
const managerRows = source.split("export const partnerDirectory: PartnerDirectoryEntry[] = [")[1].split("];")[0];
const managers = {};
for (const line of managerRows.split("\n").filter((value) => value.includes("managerEmail:"))) {
  const fields = Object.fromEntries(
    [...line.matchAll(/(id|manager|managerInitials|managerEmail): ("(?:[^"\\]|\\.)*")/g)].map((match) => [
      match[1],
      JSON.parse(match[2]),
    ]),
  );
  const { id, ...person } = fields;
  if (!id || !person.manager || !person.managerEmail) throw new Error("Expected a complete legacy directory");
  managers[id] = person;
}
if (!Object.keys(managers).length) throw new Error("Empty partner directory");
const directory = String(await read("app/meed-contacts.ts"));
const contacts = JSON.parse(directory.slice(directory.indexOf("{"), directory.lastIndexOf("}") + 1));
const sql = (value) => "'" + String(value ?? "").replaceAll("'", "''") + "'";
const insert = process.argv[4] === "--missing-only" ? "INSERT OR IGNORE" : "INSERT OR REPLACE";
const statements = [
  insert + " INTO internal_resources(name,content) VALUES ('response-template'," +
    sql(workbook.toString("base64")) +
    ");",
  insert + " INTO internal_resources(name,content) VALUES ('partner-managers'," +
    sql(JSON.stringify(managers)) +
    ");",
];
for (const [id, rows] of Object.entries(contacts)) {
  for (const c of rows) {
    const values = [id, c.role, c.company, c.name, c.title, c.email, c.phone, c.companyPhone, c.source];
    const key = "legacy-" + createHash("sha256").update(JSON.stringify(values)).digest("hex");
    statements.push(
      "INSERT OR IGNORE INTO opportunity_contacts(id,opportunity_id,role,company,name,title,email,phone,company_phone,source,updated_at) SELECT " +
        [key, ...values].map(sql).join(",") +
        ",unixepoch()*1000 WHERE EXISTS (SELECT 1 FROM opportunities WHERE id=" +
        sql(id) +
        ") AND NOT EXISTS (SELECT 1 FROM opportunity_contacts WHERE opportunity_id=" +
        sql(id) +
        " AND role=" +
        sql(c.role) +
        " AND company=" +
        sql(c.company) +
        " AND name=" +
        sql(c.name) +
        " AND title=" +
        sql(c.title) +
        " AND source=" +
        sql(c.source) +
        ");",
    );
  }
}
await writeFile(output, statements.join("\n") + "\n", { mode: 0o600, flag: "wx" });
console.log(
  "Prepared private import for",
  statements.length - 2,
  "contacts. Only existing opportunities are matched.",
);
