// One-time transfer from the outgoing production tree. Never read branch inputs
// or publish the workbook, directory or generated SQL as an artifact.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";

const outgoing = "807a9456e0fc6f52a6cd5026404d2282661e416f";
const remote = process.argv[2] === "--remote";
const run = (file, args) => execFileSync(file, args, { stdio: ["ignore", "pipe", "pipe"] });
if (remote) {
  assert.equal(process.env.GITHUB_REF, "refs/heads/main");
  assert.equal(run("git", ["rev-parse", "HEAD^1"]).toString().trim(), outgoing);
} else {
  assert.equal(process.argv[2], "--rehearse");
}
const dir = mkdtempSync(join(tmpdir(), "mtl-v2-"));
try {
  mkdirSync(join(dir, "app"));
  mkdirSync(join(dir, "public/templates"), { recursive: true });
  for (const file of ["app/data.ts", "app/meed-contacts.ts", "public/templates/response-import-template-202605.xlsx"]) {
    const data = run("git", ["show", outgoing + ":" + file]);
    if (file.endsWith(".xlsx")) {
      const fingerprint = createHash("sha256").update(data).digest("hex");
      assert.ok(readFileSync("app/response-template-version.ts", "utf8").includes(fingerprint));
    }
    writeFileSync(join(dir, file), data, { mode: 0o600 });
  }
  const path = join(dir, "v2.private.sql");
  run(process.execPath, ["scripts/prepare-private-data.mjs", dir, path, "--missing-only"]);
  const sql = readFileSync(path, "utf8");
  assert.ok(!/INSERT OR REPLACE|DELETE FROM|DROP TABLE/i.test(sql));
  const verify = "SELECT count(*) AS n FROM internal_resources WHERE name IN ('response-template','partner-managers') AND length(content)>0;";
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync("drizzle").filter(f => f.endsWith(".sql")).sort()) {
    db.exec(readFileSync(join("drizzle", file), "utf8"));
  }
  db.exec(sql);
  assert.equal(db.prepare(verify).get().n, 2);
  db.exec("UPDATE internal_resources SET content='retained'");
  db.exec(sql);
  assert.equal(db.prepare("SELECT count(*) AS n FROM internal_resources WHERE content='retained'").get().n, 2);
  db.close();
  console.log("V2.0 additive import rehearsal passed.");
  if (remote) {
    const wrangler = resolve("node_modules/.bin/wrangler");
    const execute = (...args) => run(wrangler, ["d1", "execute", "mssd_mtl_prod", "--remote", "--json", "--yes", ...args]);
    execute("--file", path);
    const result = JSON.parse(execute("--command", verify).toString());
    assert.equal(result[0]?.results?.[0]?.n, 2);
    console.log("V2.0 server resources verified.");
  }
} catch {
  // Suppress errors that can contain private SQL or command output.
  throw new Error("V2.0 transfer failed. Check the outgoing tree, workbook and D1 status before retrying.");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
