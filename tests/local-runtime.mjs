import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve, dirname } from "node:path";
import { compileFunction } from "node:vm";
import ts from "typescript";

const modules = new Map();
const require = createRequire(import.meta.url);

// Compile entire project modules with the app's TypeScript version. Replace
// only the Cloudflare bindings, identity provider and external HTTP transport.
export function fixture(t, previewTemplate = "") {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  for (const file of readdirSync("drizzle")
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    sql.exec(readFileSync("drizzle/" + file, "utf8"));
  }
  const DB = {
    prepare(query) {
      const statement = sql.prepare(query);
      let values = [];
      return {
        bind(...args) {
          values = args;
          return this;
        },
        async all() {
          return { results: statement.all(...values) };
        },
        async first() {
          return statement.get(...values) ?? null;
        },
        async raw() {
          return statement.all(...values).map((row) => Object.values(row));
        },
        run() {
          const result = statement.run(...values);
          return { ...result, meta: { changes: result.changes } };
        },
      };
    },
    async batch(statements) {
      sql.exec("BEGIN");
      try {
        // SQLite executes the entire batch before another request may start.
        const results = statements.map((stmt) => stmt.run());
        sql.exec("COMMIT");
        return results;
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      }
    },
  };
  const user = { email: "staff@demo.invalid", displayName: "Private Sender" };
  sql.exec(
    "INSERT INTO users(id,email,name,organization,identity_type,status,created_at) VALUES ('u','staff@demo.invalid','Private Sender','demo','huawei_cn','approved',1)",
  );
  const env = {
    DB,
    MEED_INGEST_TOKEN: "local-only-collector-fixture",
    MOONSHOT_API_KEY: "mock",
    MSSD_SITE_URL: "https://site.invalid/",
    RESEND_API_KEY: "test",
    RESEND_FROM_EMAIL: "test@demo.invalid",
  };
  const mail = [];
  const fetch = async (url, options) => {
    if (url === "/api/response-template") return load("./app/api/response-template/route").GET();
    if (url === "https://api.moonshot.cn/v1/chat/completions") {
      return Response.json({
        choices: [{ message: { content: JSON.stringify({ matches: [{ meedId: "visible", solutions: [] }] }) } }],
      });
    }
    if (url !== "https://api.resend.com/emails") throw new Error("Unexpected network request");
    const body = JSON.parse(options.body);
    mail.push(body);
    if (body.to[0] === "failed@demo.invalid") return Response.json({ message: "mock failure" }, { status: 400 });
    return Response.json({ id: "local-" + mail.length });
  };
  const cache = new Map();
  function load(path, root = process.cwd()) {
    if (path === "cloudflare:workers") return { env };
    if (path === "./chatgpt-auth") return { getChatGPTUser: async () => user };
    if (path === "next/headers") return {};
    if (!path.startsWith(".")) return require(path);
    const base = resolve(root, path);
    const filename = [base + ".ts", base + ".tsx", base + "/index.ts"].find(existsSync);
    if (!filename) throw new Error("Unexpected dependency " + path);
    if (cache.has(filename)) return cache.get(filename);
    if (!modules.has(filename)) {
      const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
        fileName: filename,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
      });
      modules.set(filename, compileFunction(outputText, ["exports", "require", "fetch", "__PREVIEW_RESPONSE_XLSX__"], { filename }));
    }
    const exports = {};
    cache.set(filename, exports);
    modules.get(filename)(exports, (name) => load(name, dirname(filename)), fetch, previewTemplate);
    return exports;
  }
  function add(id, review = "verified", license = "public", time = Date.parse("2026-12-04T00:00:00Z")) {
    sql
      .prepare(
        `INSERT INTO opportunities(id,title,title_en,industry,country,stage,priority,score,confidence,
      source_name,source_license,review_status,created_at,updated_at,summary,solution_matches)
      VALUES(?,?,?,'Power','伊拉克','Study','P1',71,0.8,'Public notice',?,?,?,?,'PRIVATE-NOTE',?)`,
      )
      .run(
        id,
        id + "中文",
        id,
        license,
        review,
        time,
        time,
        JSON.stringify({
          other: true,
          opportunityAnalysis: {
            fitScore: 71,
            priority: "P1",
            scoreRationale: "PRIVATE-SCORE",
            demandSummary: "PRIVATE-DEMAND",
          },
        }),
      );
  }
  return { load, DB, sql, mail, user, add, env, actions: load("./app/actions") };
}
