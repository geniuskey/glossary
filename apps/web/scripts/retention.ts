import { runDataRetention } from "../src/lib/retention";

runDataRetention()
  .then((result) => {
    console.info("[retention] completed", result);
  })
  .catch((error) => {
    console.error("[retention] failed", error instanceof Error ? { name: error.name, message: error.message } : { name: "UnknownError" });
    process.exitCode = 1;
  })
  // DB 커넥션 풀이 열려 있으면 정리를 마치고도 프로세스가 끝나지 않는다.
  .finally(() => process.exit());
