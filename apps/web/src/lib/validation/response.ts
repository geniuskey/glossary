import type { ValidationFinding, ValidationResult, ValidationSeverity } from "@glossary/engine";

const SEVERITY_RANK: Record<ValidationSeverity, number> = { error: 3, warning: 2, info: 1 };

type LineColumn = (offset: number) => { line: number; col: number };

/** 줄 시작 위치를 한 번만 구한다. 지적마다 처음부터 세면 긴 문서에서 지적 수만큼 전체를 다시 읽는다. */
function lineColumns(content: string): LineColumn {
  const starts = [0];
  for (let at = content.indexOf("\n"); at >= 0; at = content.indexOf("\n", at + 1)) starts.push(at + 1);
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle]! <= offset) low = middle;
      else high = middle - 1;
    }
    return { line: low + 1, col: offset - starts[low]! + 1 };
  };
}

export function wireFindings(content: string, findings: readonly ValidationFinding[]) {
  const lineColumn = lineColumns(content);
  return findings.map((finding) => wireFinding(lineColumn, finding));
}

function wireFinding(lineColumn: LineColumn, finding: ValidationFinding) {
  const start = lineColumn(finding.start);
  const end = lineColumn(finding.end);
  return {
    rule: finding.rule,
    severity: finding.severity,
    span: { start: finding.start, end: finding.end, line: start.line, col: start.col, endLine: end.line, endCol: end.col },
    matchedText: finding.text,
    ...(finding.termId ? { termId: finding.termId } : {}),
    ...(finding.slug ? { slug: finding.slug } : {}),
    ...(finding.surfaceKind ? { surfaceKind: finding.surfaceKind } : {}),
    message: finding.message,
    ...(finding.replacement ? { suggestions: [{ ...finding.replacement, reason: "canonical" }] } : {}),
    ...(finding.candidates ? { candidates: finding.candidates } : {}),
  };
}

export function filterResult(result: ValidationResult, minSeverity: ValidationSeverity): ValidationResult {
  const findings = result.findings.filter((finding) => SEVERITY_RANK[finding.severity] >= SEVERITY_RANK[minSeverity]);
  return {
    ...result,
    findings,
    stats: {
      matched: result.stats.matched,
      errors: findings.filter((finding) => finding.severity === "error").length,
      warnings: findings.filter((finding) => finding.severity === "warning").length,
      unregistered: findings.filter((finding) => finding.rule === "unregistered").length,
    },
  };
}
