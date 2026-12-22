import { sql } from "drizzle-orm";
import { attachments } from "@glossary/db";
import { apiError, methodStubs, withApiErrors } from "@/lib/api-error";
import { isResponse, requireAuth } from "@/lib/auth/require";
import { getDb } from "@/lib/db";
import {
  IMAGE_UPLOAD_CONTENT_LENGTH_SLOP,
  ImageProcessingError,
  MAX_IMAGE_INPUT_BYTES,
  processImage,
  safeOriginalFilename,
} from "@/lib/attachments/image";

const ALLOWED_METHODS = ["POST"];
const { GET, PUT, PATCH, DELETE, OPTIONS } = methodStubs(ALLOWED_METHODS);
export { GET, PUT, PATCH, DELETE, OPTIONS };

export const POST = withApiErrors(async (request: Request) => {
  const auth = await requireAuth(request, "write");
  if (isResponse(auth)) return auth;

  const contentLength = Number(request.headers.get("content-length") ?? "");
  if (
    Number.isFinite(contentLength)
    && contentLength > MAX_IMAGE_INPUT_BYTES + IMAGE_UPLOAD_CONTENT_LENGTH_SLOP
  ) {
    return apiError("payload_too_large", "원본 이미지는 10MB 이하여야 합니다.", 413);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return apiError("validation_failed", "요청 본문이 올바른 form-data 형식이 아닙니다.", 400);
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return apiError("validation_failed", "file 필드에 이미지가 필요합니다.", 400);
  }
  if (file.size > MAX_IMAGE_INPUT_BYTES) {
    return apiError("payload_too_large", "원본 이미지는 10MB 이하여야 합니다.", 413);
  }

  let image;
  try {
    image = await processImage(Buffer.from(await file.arrayBuffer()));
  } catch (error) {
    if (error instanceof ImageProcessingError) {
      return apiError(
        error.code === "too_large" ? "payload_too_large" : "validation_failed",
        error.message,
        error.code === "too_large" ? 413 : 400,
      );
    }
    throw error;
  }

  const originalFilename = safeOriginalFilename(file.name);
  const uploadedBy = auth.kind === "user" ? auth.user.id : null;
  const [saved] = await getDb()
    .insert(attachments)
    .values({
      sha256: image.sha256,
      data: image.data,
      storedMime: image.storedMime,
      byteSize: image.byteSize,
      width: image.width,
      height: image.height,
      originalFilename,
      originalMime: file.type || "application/octet-stream",
      originalBytes: file.size,
      uploadedBy,
    })
    // 같은 이미지를 다시 올리면 보존 기간을 새로 센다. 그대로 두면 30일 전에 올렸던 미사용
    // 이미지를 새 글에 붙인 직후, 저장하기 전에 보존 정리가 지워 깨진 이미지가 남는다.
    .onConflictDoUpdate({ target: attachments.sha256, set: { createdAt: new Date() } })
    .returning({ inserted: sql<boolean>`(xmax = 0)` });

  return Response.json(
    {
      sha256: image.sha256,
      url: `/api/v1/attachments/${image.sha256}`,
      mime: image.storedMime,
      byteSize: image.byteSize,
      width: image.width,
      height: image.height,
      originalFilename,
    },
    { status: saved?.inserted ? 201 : 200 },
  );
});
