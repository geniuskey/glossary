import "server-only";

function balancedJsonCandidates(text: string): string[] {
  let start = -1;
  const stack: string[] = [];
  const candidates: string[] = [];
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (stack.length === 0 && (char === "{" || char === "[")) {
      start = index;
      stack.push(char);
      continue;
    }
    if (stack.length === 0) continue;
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === "{" || char === "[") stack.push(char);
    else if (char === "}" || char === "]") {
      const expected = char === "}" ? "{" : "[";
      if (stack[stack.length - 1] !== expected) {
        // A malformed outer object must not make a valid-looking nested array
        // parse as if it were the model's complete response.
        stack.length = 0;
        start = -1;
        quoted = false;
        escaped = false;
        continue;
      }
      stack.pop();
      if (stack.length === 0 && start >= 0) {
        candidates.push(text.slice(start, index + 1));
        start = -1;
      }
    }
  }
  return candidates;
}

function tryParse(text: string): { value: unknown } | null {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return null;
  }
}

/**
 * Parses common model wrappers without accepting arbitrary prose as data.
 *
 * 온전한 JSON은 손대지 않고 먼저 읽는다. 코드 펜스를 미리 지우면 본문 필드 안의 코드 블록까지
 * 사라져, 수정안이 펜스 없는 본문으로 저장된다. 펜스는 JSON 바깥의 글이라 지울 필요도 없다.
 */
export function parseAiJson(raw: string): unknown {
  const whole = tryParse(raw.trim());
  if (whole) return whole.value;
  const answer = raw.replace(/<think>[\s\S]*?<\/think>/gi, " ").trim();
  const parsed = [answer, ...balancedJsonCandidates(answer)].map(tryParse).filter((item) => item !== null);
  // "참고 [1] 근거입니다. {...}"의 각주를 답으로 고르지 않도록 객체를 먼저 찾는다.
  return (parsed.find((item) => item.value !== null && typeof item.value === "object" && !Array.isArray(item.value)) ?? parsed[0])?.value ?? null;
}
