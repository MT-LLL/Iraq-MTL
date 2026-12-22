import vinext from "vinext";
import { defineConfig } from "vite";
import { previewTemplate } from "./build/preview-template";
import { sites } from "./build/sites-vite-plugin";

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";

// Keep the Vite plugin's local Worker entry settings here, but leave runtime
// compatibility flags and D1/R2 resource bindings to wrangler.toml. Defining
// these values in both places duplicates them in dist/server/wrangler.json and
// causes Wrangler's version upload validation to fail.
const localBindingConfig = {
  main: "./worker/index.ts",
};

export default defineConfig(async ({ command }) => {
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  // Keep the React Server Components Flight protocol module out of Vite's
  // dependency optimizer. Re-optimizing it can create a second module
  // instance mid-stream and crash Server Action responses with
  // "chunk.reason.enqueueModel is not a function".
  const rscFlightOptimizerExclusion = ["react-server-dom-webpack"];

  return {
    optimizeDeps: {
      exclude: rscFlightOptimizerExclusion,
    },
    environments: {
      rsc: {
        define: {
          // The production Worker still serves the old receipt page before merge.
          __RECEIPT_PREVIEW_ORIGIN__: JSON.stringify(process.env.WORKERS_CI_BRANCH === "codex/phase-one-data-integrity"
            ? "https://codex-phase-one-data-integrity-iraq-mtl.lihui9329.workers.dev" : ""),
          __PREVIEW_RESPONSE_XLSX__: JSON.stringify(command === "build" ? await previewTemplate() : ""),
        },
        optimizeDeps: {
          exclude: rscFlightOptimizerExclusion,
        },
      },
      ssr: {
        optimizeDeps: {
          exclude: rscFlightOptimizerExclusion,
        },
      },
    },
    server: isCodexSeatbeltSandbox
      ? { watch: { useFsEvents: false, usePolling: true } }
      : undefined,
    plugins: [
      vinext(),
      sites(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        config: localBindingConfig,
      }),
    ],
  };
});
