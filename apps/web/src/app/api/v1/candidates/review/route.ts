import { methodStubs, withApiErrors } from "@/lib/api-error";
import { isResponse, requireAuth } from "@/lib/auth/require";
import { reviewOpenCandidates } from "@/lib/validation/candidate-review";
import { refineTelemetry } from "@/lib/validation/refine";

const ALLOWED_METHODS = ["POST"];
const { GET, PUT, PATCH, DELETE, OPTIONS } = methodStubs(ALLOWED_METHODS);
export { GET, PUT, PATCH, DELETE, OPTIONS };

/** 열린 후보 중 일반어로 보이는 것을 제안만 한다. 무시는 `/candidates/{id}/dismiss`로 따로 한다. */
export const POST = withApiErrors(async (request: Request) => {
  const auth = await requireAuth(request, "write");
  if (isResponse(auth)) return auth;
  const abort = new AbortController();
  request.signal?.addEventListener("abort", () => abort.abort(), { once: true });
  const review = await reviewOpenCandidates({
    telemetry: refineTelemetry(auth, abort.signal),
    rateLimitKey: auth.kind === "user" ? `user:${auth.user.id}` : `key:${auth.keyId}`,
  });
  return Response.json(review);
});
