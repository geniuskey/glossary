"use client";

import type { ComponentProps } from "react";

/**
 * 고르면 바로 폼을 제출하는 select. 서버 컴포넌트의 GET 필터 폼에서 "적용" 버튼을 한 번 더
 * 누르게 하지 않으려고 쓴다. 폼과 이름은 그대로라 JS가 없어도 제출 버튼으로 동작한다.
 */
export function AutoSubmitSelect(props: ComponentProps<"select">) {
  return <select {...props} onChange={(event) => { props.onChange?.(event); event.currentTarget.form?.requestSubmit(); }} />;
}
