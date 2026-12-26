import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const migrations = readdirSync("drizzle")
  .filter((name) => name.endsWith(".sql"))
  .sort();
const read = (name) => readFileSync("drizzle/" + name, "utf8");

// SQL preparation checks every required column without reading business data.
export function schemaProbe() {
  const db = new DatabaseSync(":memory:");
  try {
    for (const file of migrations) db.exec(read(file));
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%'")
      .all();
    return tables
      .map(({ name }) => {
        const columns = db.prepare("SELECT name FROM pragma_table_info(?)").all(name);
        return "SELECT " + columns.map((col) => "[" + col.name + "]").join(",") + " FROM [" + name + "] LIMIT 0;";
      })
      .join("\n");
  } finally {
    db.close();
  }
}

// Apply known additive upgrades. Never replay the initial database creation
// or infer a missing column from a failing Wrangler invocation.
export function upgrade(execute) {
  const probe = schemaProbe();
  const current = execute("PRAGMA table_info(opportunities);");
  if (!Array.isArray(current) || !current.some((col) => col.name === "id")) {
    throw new Error("Existing opportunities table required. Check the D1 target and baseline migrations.");
  }
  const existing = new Set(current.map((col) => col.name));
  const pending = [];
  for (const name of migrations) {
    if (/^000[78]_/.test(name)) {
      for (const statement of read(name)
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean)) {
        const match = /^ALTER TABLE opportunities ADD COLUMN (\w+) /i.exec(statement);
        if (!match) throw new Error("Unexpected upgrade in " + name);
        if (!existing.has(match[1])) pending.push(statement + ";");
      }
    } else if (/^(000[569]|001[012])_/.test(name)) {
      pending.push(read(name));
    }
  }
  for (const statement of pending) execute(statement);
  execute(probe);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const target = process.argv[2];
  if (!["--local", "--remote"].includes(target)) throw new Error("Select --local or --remote explicitly");
  upgrade((command) => {
    const raw = execFileSync(
      resolve("node_modules/.bin/wrangler"),
      ["d1", "execute", "mssd_mtl_prod", target, "--json", `--command=${command}`],
      { encoding: "utf8" },
    );
    const output = JSON.parse(raw);
    if (!Array.isArray(output) || !output.length || output.some((item) => item.success !== true)) {
      throw new Error("D1 did not confirm execution");
    }
    return output[0].results;
  });
  console.log("D1 schema verified.");
}
