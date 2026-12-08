"use client";

import { useState, type InputHTMLAttributes } from "react";

/**
 * 비밀번호 칸에 "보기" 토글을 단다. 모바일 키보드로 긴 비밀번호를 칠 때 한 글자
 * 오타를 확인할 방법이 없으면, 사용자는 로그인 실패 문구만 보고 같은 오타를 반복한다.
 */
export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={visible ? "text" : "password"} className={`${props.className ?? "field"} pr-14`} />
      <button
        type="button"
        onClick={() => setVisible((value) => !value)}
        aria-pressed={visible}
        aria-label={visible ? "비밀번호 숨기기" : "비밀번호 보기"}
        className="absolute inset-y-0 right-0 flex items-center px-3 text-xs font-medium text-ink-3 hover:text-ink"
      >
        {visible ? "숨기기" : "보기"}
      </button>
    </div>
  );
}
