"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/recruiting", label: "파이프라인" },
  { href: "/recruiting/reports", label: "보고서" },
  { href: "/recruiting/outbound", label: "아웃바운드" },
  { href: "/recruiting/settings", label: "설정" },
];

export function TaNav() {
  const path = usePathname();
  return (
    <nav className="mx-auto flex max-w-[1400px] gap-6 overflow-x-auto px-4 sm:px-8" aria-label="TA 메뉴">
      {TABS.map((t) => {
        const on = t.href === "/recruiting" ? path === t.href : path.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={`-mb-px shrink-0 border-b-2 py-3 text-sm font-semibold ${on ? "border-ink-900 text-ink-900" : "border-transparent text-ink-400 hover:text-ink-700"}`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
