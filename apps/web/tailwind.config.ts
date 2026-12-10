import type { Config } from "tailwindcss";

// 색은 globals.css의 CSS 변수 하나에서만 나온다. 여기서는 그 변수를 의미 이름에
// 매핑만 한다 — 화면 코드에 slate-300 같은 팔레트 값이 직접 박히면 테마 전환이
// 구조적으로 불가능해지기 때문이다(alpha 채널을 쓰려고 `<alpha-value>` 형식으로 둔다).
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

// 정보 밀도(보통/촘촘). 여백·간격·컨트롤 높이에 쓰는 작은 간격(0.5~12, 3rem까지)만 --density를
// 곱한다. 큰 값(사이드바·메뉴 폭 같은 레이아웃 폭)과 글자 크기는 그대로 두어야 촘촘하게 해도
// 글자가 작아지거나 칸이 좁아져 잘리지 않는다. --density는 globals.css가 data-density로 정한다.
const DENSITY_SCALED_STEPS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const spacing = Object.fromEntries(DENSITY_SCALED_STEPS.map((step) => [String(step), `calc(${step * 0.25}rem * var(--density, 1))`]));

export default {
  content: ["./src/**/*.{ts,tsx}"],
  darkMode: ["class", '[data-theme="dark"]'],
  theme: {
    extend: {
      spacing,
      colors: {
        paper: token("paper"),
        panel: { DEFAULT: token("panel"), 2: token("panel-2") },
        line: { DEFAULT: token("line"), strong: token("line-strong") },
        ink: { DEFAULT: token("ink"), 2: token("ink-2"), 3: token("ink-3") },
        brand: {
          DEFAULT: token("brand"),
          2: token("brand-2"),
          soft: token("brand-soft"),
          on: token("brand-on"),
        },
        accent: { DEFAULT: token("accent"), soft: token("accent-soft") },
        info: { DEFAULT: token("info"), soft: token("info-soft") },
        ok: { DEFAULT: token("ok"), soft: token("ok-soft") },
        warn: { DEFAULT: token("warn"), soft: token("warn-soft") },
        danger: { DEFAULT: token("danger"), soft: token("danger-soft") },
        grid: token("grid-line"),
      },
      fontFamily: {
        sans: [
          "Pretendard Variable",
          "Pretendard",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Apple SD Gothic Neo",
          "Malgun Gothic",
          "system-ui",
          "sans-serif",
        ],
        mono: ["ui-monospace", "SFMono-Regular", "Cascadia Mono", "Consolas", "D2Coding", "monospace"],
      },
      // 그림자 색도 토큰이다 — 다크 테마에서 남색 기운의 그림자는 면보다 밝아 뿌옇게 뜬다.
      boxShadow: {
        xs: "0 1px 2px rgb(var(--shadow-ink) / 0.05)",
        sm: "0 1px 3px rgb(var(--shadow-ink) / 0.07), 0 1px 2px -1px rgb(var(--shadow-ink) / 0.05)",
        md: "0 4px 10px -3px rgb(var(--shadow-ink) / 0.1), 0 2px 4px -2px rgb(var(--shadow-ink) / 0.06)",
        lg: "0 12px 28px -8px rgb(var(--shadow-ink) / 0.18), 0 4px 8px -4px rgb(var(--shadow-ink) / 0.08), 0 0 0 1px rgb(var(--shadow-ink) / 0.03)",
        raised: "0 6px 16px -6px rgb(var(--shadow-ink) / 0.14), 0 2px 4px -2px rgb(var(--shadow-ink) / 0.06)",
        button: "0 1px 2px rgb(var(--shadow-ink) / 0.18), inset 0 1px 0 rgb(255 255 255 / 0.14)",
        pop: "0 16px 40px -12px rgb(var(--shadow-ink) / 0.24), 0 4px 10px -4px rgb(var(--shadow-ink) / 0.1), 0 0 0 1px rgb(var(--shadow-ink) / 0.04)",
        cell: "inset 0 0 0 2px rgb(var(--selection))",
      },
      keyframes: {
        "fade-up": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "none" },
        },
      },
      animation: { "fade-up": "fade-up 140ms ease-out" },
    },
  },
  plugins: [],
} satisfies Config;
