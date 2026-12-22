import { execFile, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, test } from "vitest";

// 타입 검사와 `tsx --conditions=react-server` 실행이 모두 정상이어도 배포용 번들만 시작에
// 실패한 적이 있다. 번들은 이미지 안에서만 돌아 아무 테스트도 그 사실을 보지 못했다.
const run = promisify(execFile);
let outdir = "";

beforeAll(async () => {
  outdir = await mkdtemp(path.join(tmpdir(), "glossary-worker-"));
  await run(process.execPath, [path.resolve(import.meta.dirname, "../scripts/bundle-worker.mjs"), outdir]);
}, 30_000);

afterAll(async () => { await rm(outdir, { recursive: true, force: true }); });

test("묶은 동기화 CLI가 node_modules 없이 실행된다", async () => {
  const { stdout } = await run(process.execPath, [path.join(outdir, "sync.mjs"), "status"]);
  expect(stdout).toContain("이 서버:");
}, 20_000);

test("묶은 색인 워커가 시작되고 SIGTERM을 받으면 스스로 끝난다", async () => {
  const worker = spawn(process.execPath, [path.join(outdir, "rag-worker.mjs")], {
    env: { ...process.env, GLOSSARY_RAG_WORKER_IDLE_MS: "250" },
  });
  try {
    let log = "";
    worker.stderr.on("data", (chunk) => { log += chunk; });
    const exited = new Promise<number | null>((resolve) => worker.once("exit", resolve));
    await new Promise<void>((resolve, reject) => {
      worker.stdout.on("data", (chunk) => {
        log += chunk;
        if (log.includes("[retention] completed")) resolve();
      });
      void exited.then(() => reject(new Error(`워커가 시작하지 못했습니다: ${log.slice(-500)}`)));
    });
    worker.kill("SIGTERM");
    // DB 커넥션 풀이 이벤트 루프를 붙잡으면 여기서 영영 기다린다.
    expect(await exited).toBe(0);
  } finally {
    worker.kill("SIGKILL");
  }
}, 20_000);
