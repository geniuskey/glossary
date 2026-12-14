"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Visit = { id: string; name: string };
const LIMIT = 6;

function visitKey(viewerId: string) {
  return `glossary.recentTerms.${viewerId}`;
}

function readVisits(key: string): Visit[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter((v) => v && typeof v.id === "string" && typeof v.name === "string").slice(0, LIMIT);
  } catch {
    return [];
  }
}

// 실제로 열린 상세 화면만 기록한다. 링크 미리 가져오기와 서버 렌더링은 제외한다.
export function RecordTermView({ viewerId, id, name }: Visit & { viewerId: string }) {
  useEffect(() => {
    const key = visitKey(viewerId);
    const next = [{ id, name }, ...readVisits(key).filter((v) => v.id !== id)].slice(0, LIMIT);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // 브라우저가 저장을 막아도 용어를 읽을 수 있다.
    }
  }, [viewerId, id, name]);
  return null;
}

export function RecentlyViewedTerms({ viewerId }: { viewerId: string }) {
  const key = visitKey(viewerId);
  const [visits, setVisits] = useState<Visit[]>([]);
  useEffect(() => {
    const refresh = () => setVisits(readVisits(key));
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [key]);

  if (!visits.length) return null;
  return (
    <nav aria-label="최근 본 용어" className="mt-4 flex flex-wrap items-center gap-2 text-xs">
      <span className="font-medium text-ink-2">최근 본 용어</span>
      {visits.map(({ id, name }) => (
        <Link key={id} href={`/g/${encodeURIComponent(id)}`} className="chip max-w-full hover:border-brand/40 hover:text-brand">
          <span className="truncate">{name}</span>
        </Link>
      ))}
      <button
        type="button"
        className="btn-quiet btn-sm"
        aria-label="최근 본 용어 기록 지우기"
        onClick={() => {
          try {
            localStorage.removeItem(key);
          } catch {
            // 저장소 접근이 차단된 경우에도 이 화면에서는 숨긴다.
          }
          setVisits([]);
        }}
      >지우기</button>
    </nav>
  );
}
