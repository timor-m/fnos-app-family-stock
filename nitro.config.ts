import { fileURLToPath } from "node:url";
import templateConfig from "./template.config.json" with { type: "json" };

export default defineNitroConfig({
  preset: "node-middleware",
  // The QQ connector imports a CLI-only renderer with legacy octal escapes.
  // Authorization images are only rendered for the authenticated settings page.
  alias: { "qrcode-terminal": fileURLToPath(new URL("./packages/server/utils/no-terminal-qr.ts", import.meta.url)) },
  baseURL: process.env.APP_DEPLOYMENT === "docker" ? "/" : `${templateConfig.gatewayPrefix}/`,
  serverDir: "packages/server",
  output: {
    dir: ".server-dist"
  },
  publicAssets: [
    {
      dir: ".ui-dist"
    }
  ],
  runtimeConfig: {
    appName: templateConfig.appName,
    appTitle: templateConfig.appTitle,
    appPort: templateConfig.localDevPort,
    logLevel: templateConfig.logLevel,
    logDir: `/var/apps/${templateConfig.appName}/var/log`,
    storageDir: `/var/apps/${templateConfig.appName}/var/data`,
    aiEnabled: false,
    aiProvider: "deepseek"
  },
  routeRules: {
    "/": {
      prerender: false
    },
    "/healthz": {
      headers: {
        "cache-control": "no-store"
      }
    }
  }
});
