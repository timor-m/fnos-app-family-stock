import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { fileURLToPath, URL } from "node:url";
import templateConfig from "../../template.config.json" with { type: "json" };
import {pdfAssets} from './pdf-assets';

const appPort = Number(process.env.APP_PORT || templateConfig.localDevPort);
const webPort = Number(process.env.WEB_PORT || appPort + 1);
const gatewayPrefix = process.env.APP_DEPLOYMENT === "docker" ? "" : templateConfig.gatewayPrefix;

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: `${gatewayPrefix}/`,
  plugins: [vue(),pdfAssets()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url))
    }
  },
  server: {
    host: "127.0.0.1",
    port: webPort,
    strictPort: true,
    proxy: {
      [`${gatewayPrefix}/api`]: `http://127.0.0.1:${appPort}`,
      [`${gatewayPrefix}/healthz`]: `http://127.0.0.1:${appPort}`
    }
  },
  build: {
    outDir: fileURLToPath(new URL("../../.ui-dist", import.meta.url)),
    emptyOutDir: true,
    /*
     * 飞牛 App 内嵌 WebView 可能停留在 iOS 15 等旧内核。Vite 8 用 lightningcss 压缩 CSS 时，
     * 若目标是现代浏览器会把媒体查询改写成区间语法（width<=760px，Safari 16.4 才支持），
     * 旧内核整段丢弃 @media 规则，移动端样式全部失效显示桌面布局；按旧内核降级编译可保留经典语法。
     */
    target: ["chrome80", "safari13", "edge80", "firefox78"]
  }
});
