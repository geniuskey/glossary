import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

// 운영 worker 이미지에는 node_modules도 tsx도 없다. 색인 워커와 동기화 CLI를 파일 하나씩으로
// 묶는다. Dockerfile과 tests/worker-bundle.test.ts가 같은 설정을 쓰도록 여기서만 정한다.
const scripts = path.dirname(fileURLToPath(import.meta.url));
const outdir = process.argv[2];
if (!outdir) throw new Error("사용법: node bundle-worker.mjs <출력 폴더>");

await build({
  entryPoints: ["rag-worker.ts", "sync.ts"].map((file) => path.join(scripts, file)),
  outdir: path.resolve(outdir),
  outExtension: { ".js": ".mjs" },
  bundle: true,
  minify: true,
  platform: "node",
  format: "esm",
  target: "node22",
  logLevel: "warning",
  // 아래 둘이 없으면 번들은 만들어지지만 시작하자마자 죽는다. `server-only`는 react-server
  // 조건이 아니면 예외를 던지는 쪽이 묶이고, undici는 CommonJS라 ESM 안에서 require를 찾는다.
  conditions: ["react-server"],
  banner: { js: 'import{createRequire as __createRequire}from"node:module";const require=__createRequire(import.meta.url);' },
});
