// libheif-js 的 emscripten 加载器在 Node 分支用 CJS 的 __dirname 定位 libheif.wasm，
// nitro 把依赖打包成 ESM 后该变量不存在，模块求值即抛 ReferenceError 导致整个服务起不来。
// 这里按打包后 chunk 的实际位置把 __dirname 指向随包发布的 server/public（libheif.wasm 所在目录）。
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const globalRef = globalThis as { __dirname?: string };

if (globalRef.__dirname === undefined) {
  try {
    globalRef.__dirname = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "public");
  } catch {
    globalRef.__dirname = process.cwd();
  }
}
