import Link from "next/link";
import { ChevronLeft, ChevronRight, FileSpreadsheet } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { eventsBetween, importsBetween, loadRecruiting, type EventRow } from "@/lib/recruiting-db";
import { STAGES } from "@/lib/recruiting";
import { daysIn, kstToday, periodOf, weekday, type PeriodKind } from "@/lib/ta";
import { PageShell } from "@/components/ui";

export const metadata = { title: "보고서 · TA" };

const KINDS: { key: PeriodKind; label: string }[] = [
  { key: "month", label: "월간" },
  { key: "week", label: "주간" },
  { key: "day", label: "일간" },
];
const STEP_KEYS = ["screen", "int1", "int2", "offer", "hired"] as const;
const stageName = (k: string) => STAGES.find((s) => s.key === k)?.name ?? k;

function summarize(ev: EventRow[]) {
  const by = (pred: (e: EventRow) => boolean) => ev.filter(pred).length;
  return {
    applied: by((e) => e.kind === "applied"),
    stage: Object.fromEntries(STEP_KEYS.map((k) => [k, by((e) => e.kind === "stage" && e.stage === k)])) as Record<(typeof STEP_KEYS)[number], number>,
    out: by((e) => e.kind === "rejected" || e.kind === "withdrawn"),
  };
}

function Delta({ now, prev }: { now: number; prev: number }) {
  const d = now - prev;
  if (!prev && !now) return <span className="text-ink-400">–</span>;
  return (
    <span className={d > 0 ? "text-brand-700" : d < 0 ? "text-red-600" : "text-ink-500"}>
      {d > 0 ? "▲" : d < 0 ? "▼" : "–"} {Math.abs(d)}
    </span>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ p?: string; d?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const kind: PeriodKind = sp.p === "week" || sp.p === "day" ? sp.p : "month";
  const today = kstToday();
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? "") ? sp.d! : today;
  const period = periodOf(kind, anchor);
  const prevP = periodOf(kind, period.prev);

  const [ev, prevEv, imports, data] = await Promise.all([
    eventsBetween(period.start, period.end),
    eventsBetween(prevP.start, prevP.end),
    importsBetween(period.start, period.end),
    loadRecruiting({ includeClosed: true }),
  ]);
  const now = summarize(ev);
  const prev = summarize(prevEv);
  const jobTitle = new Map(data.jobs.map((j) => [j.id, j.title]));
  const href = (k: PeriodKind, d: string) => `/recruiting/reports?p=${k}&d=${d}`;
  const prevLabel = kind === "month" ? "지난달" : kind === "week" ? "지난주" : "전날";

  const kpis = [
    { label: "신규 지원", v: now.applied, p: prev.applied },
    { label: "서류검토 진입", v: now.stage.screen, p: prev.stage.screen },
    { label: "1차 면접 진입", v: now.stage.int1, p: prev.stage.int1 },
    { label: "2차 면접 진입", v: now.stage.int2, p: prev.stage.int2 },
    { label: "처우협의 진입", v: now.stage.offer, p: prev.stage.offer },
    { label: "입사 확정", v: now.stage.hired, p: prev.stage.hired, hire: true },
    { label: "불합격·포기", v: now.out, p: prev.out },
  ];

  // 공고별
  const jobIds = [...new Set(ev.map((e) => e.jobId))].sort((a, b) => (jobTitle.get(a) ?? "").localeCompare(jobTitle.get(b) ?? ""));
  const jobRows = jobIds.map((id) => ({ id, title: jobTitle.get(id) ?? "(삭제된 공고)", s: summarize(ev.filter((e) => e.jobId === id)) }));
  // 경로별 신규 지원
  const src = new Map<string, number>();
  for (const e of ev) if (e.kind === "applied") src.set(e.source || "기타", (src.get(e.source || "기타") ?? 0) + 1);
  const srcRows = [...src].sort((a, b) => b[1] - a[1]);
  const srcMax = Math.max(1, ...srcRows.map((r) => r[1]));
  // 일별 추이 (월·주)
  const days = kind === "day" ? [] : daysIn(period);
  const perDay = days.map((d) => ({ d, applied: ev.filter((e) => e.kind === "applied" && e.at === d).length, moved: ev.filter((e) => e.kind === "stage" && e.at === d).length }));
  const dayMax = Math.max(1, ...perDay.map((x) => x.applied + x.moved));
  const funnel = [{ k: "applied", n: now.applied }, ...STEP_KEYS.map((k) => ({ k, n: now.stage[k] }))];
  const funnelMax = Math.max(1, ...funnel.map((f) => f.n));

  return (
    <PageShell>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[clamp(28px,3.4vw,40px)] font-bold leading-tight tracking-[-0.02em]">{period.label} 채용 보고서</h1>
          <p className="mt-1 text-[15px] text-ink-600">
            신규 지원 {now.applied}명, 면접 진입 {now.stage.int1}명, 입사 확정 {now.stage.hired}명 ({prevLabel} 대비 신규 지원 {now.applied - prev.applied >= 0 ? "+" : "−"}
            {Math.abs(now.applied - prev.applied)})
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-ink-200 p-0.5">
            {KINDS.map((k) => (
              <Link
                key={k.key}
                href={href(k.key, anchor)}
                className={`rounded-md px-3 py-1.5 text-sm font-semibold ${kind === k.key ? "bg-ink-900 text-white" : "text-ink-500 hover:text-ink-900"}`}
              >
                {k.label}
              </Link>
            ))}
          </div>
          <div className="flex items-center">
            <Link href={href(kind, period.prev)} className="btn-ghost h-9 w-9 p-0" aria-label="이전 기간">
              <ChevronLeft size={18} />
            </Link>
            <Link href={href(kind, today)} className="btn-ghost px-2">
              {kind === "month" ? "이번 달" : kind === "week" ? "이번 주" : "오늘"}
            </Link>
            <Link href={href(kind, period.next)} className="btn-ghost h-9 w-9 p-0" aria-label="다음 기간">
              <ChevronRight size={18} />
            </Link>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-ink-200 bg-ink-200 sm:grid-cols-4 xl:grid-cols-7">
        {kpis.map((k) => (
          <div key={k.label} className="bg-white px-4 py-3.5">
            <div className="text-[13px] text-ink-500">
              {k.hire ? <span className="rounded-[3px] bg-[#ffe600] px-1 text-ink-900">{k.label}</span> : k.label}
            </div>
            <div className="mt-0.5 text-[28px] font-bold leading-tight tracking-tight tabular-nums">{k.v}</div>
            <div className="text-xs tabular-nums text-ink-500">
              {prevLabel} {k.p} · <Delta now={k.v} prev={k.p} />
            </div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[13px] text-ink-500">
        신규 지원은 지원일 기준, 단계 진입·불합격은 그 변화가 반영된 업로드 날짜 기준이에요. 매일 올릴수록 날짜가 정확해져요.
      </p>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="min-w-0">
          <h2 className="mb-3 text-xl font-bold tracking-[-0.01em]">이 기간에 단계를 넘은 인원</h2>
          <div className="grid gap-2">
            {funnel.map((f) => (
              <div key={f.k} className="grid grid-cols-[6.5em_minmax(0,1fr)_3em] items-center gap-3 text-sm">
                <span className={f.k === "hired" ? "font-semibold" : ""}>{f.k === "applied" ? "신규 지원" : stageName(f.k)}</span>
                <span className="h-6 rounded-r bg-ink-100">
                  <span className="block h-full rounded-r" style={{ width: `${(f.n / funnelMax) * 100}%`, background: f.k === "hired" ? "#ffe600" : "#101828" }} />
                </span>
                <span className="text-right font-semibold tabular-nums">{f.n}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="min-w-0">
          <h2 className="mb-3 text-xl font-bold tracking-[-0.01em]">경로별 신규 지원</h2>
          {srcRows.length ? (
            <div className="grid gap-2">
              {srcRows.map(([k, n]) => (
                <div key={k} className="grid grid-cols-[7em_minmax(0,1fr)_3em] items-center gap-3 text-sm">
                  <span className="truncate">{k}</span>
                  <span className="h-3.5 rounded-r bg-ink-100">
                    <span className="block h-full rounded-r bg-[#257de0]" style={{ width: `${(n / srcMax) * 100}%` }} />
                  </span>
                  <span className="text-right tabular-nums">{n}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-ink-400">이 기간에 들어온 지원이 없어요.</p>
          )}
        </section>
      </div>

      {days.length > 0 && (
        <section className="mt-9">
          <h2 className="mb-1 text-xl font-bold tracking-[-0.01em]">하루하루</h2>
          <p className="mb-3 text-[13px] text-ink-500">
            <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#257de0] align-[-1px]" />신규 지원
            <span className="ml-3 mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-ink-300 align-[-1px]" />단계 이동 · 막대를 누르면 그날 보고서
          </p>
          <div className="overflow-x-auto">
            <div className="flex h-40 min-w-[560px] items-end gap-1">
              {perDay.map((x) => (
                <Link
                  key={x.d}
                  href={href("day", x.d)}
                  title={`${x.d} (${weekday(x.d)}) 신규 지원 ${x.applied} · 단계 이동 ${x.moved}`}
                  className="group flex h-full min-w-0 flex-1 flex-col justify-end"
                >
                  <span className="block rounded-t-[3px] bg-ink-300 group-hover:bg-ink-400" style={{ height: `${(x.moved / dayMax) * 100}%` }} />
                  <span className="block bg-[#257de0] group-hover:opacity-80" style={{ height: `${(x.applied / dayMax) * 100}%` }} />
                  <span className={`mt-1 text-center text-[11px] tabular-nums ${["토", "일"].includes(weekday(x.d)) ? "text-ink-300" : "text-ink-500"}`}>
                    {kind === "week" ? `${+x.d.slice(8)}(${weekday(x.d)})` : +x.d.slice(8)}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {kind === "day" && (
        <section className="mt-9">
          <h2 className="mb-3 text-xl font-bold tracking-[-0.01em]">이날 올린 파일</h2>
          {imports.length ? (
            <div className="table-wrap">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="px-4 py-2.5">시각</th>
                    <th className="px-4 py-2.5">파일</th>
                    <th className="px-4 py-2.5">올린 사람</th>
                    <th className="px-4 py-2.5 text-right">지원자</th>
                    <th className="px-4 py-2.5 text-right">신규</th>
                    <th className="px-4 py-2.5 text-right">단계·상태 변경</th>
                    <th className="px-4 py-2.5 text-right">삭제</th>
                  </tr>
                </thead>
                <tbody>
                  {imports.map((im) => (
                    <tr key={im.id} className="border-t border-ink-100">
                      <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">{im.createdAt.slice(11)}</td>
                      <td className="px-4 py-2.5">
                        <span className="flex items-center gap-1.5">
                          <FileSpreadsheet size={14} className="shrink-0 text-ink-400" />
                          {im.fileName}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">{im.actorName}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{im.applicants}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{im.added}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{im.moved}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{im.removed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-ink-400">이날 올린 파일이 없어요. 위 숫자는 지원일(00시~24시) 기준이에요.</p>
          )}
        </section>
      )}

      <section className="mt-9">
        <h2 className="mb-3 text-xl font-bold tracking-[-0.01em]">공고별</h2>
        {jobRows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ink-900 text-ink-500">
                  <th className="py-2 pr-2 text-left font-medium">공고</th>
                  {["신규 지원", "서류검토", "1차", "2차", "처우", "입사", "불합격·포기"].map((h) => (
                    <th key={h} className="whitespace-nowrap px-2 py-2 text-right font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {jobRows.map((r) => (
                  <tr key={r.id} className="border-b border-ink-100">
                    <td className="py-2.5 pr-2 font-medium">{r.title}</td>
                    {[r.s.applied, r.s.stage.screen, r.s.stage.int1, r.s.stage.int2, r.s.stage.offer, r.s.stage.hired, r.s.out].map((v, i) => (
                      <td key={i} className={`px-2 py-2.5 text-right tabular-nums ${i === 5 && v ? "font-bold" : ""} ${v ? "" : "text-ink-300"}`}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-ink-400">이 기간에 기록된 움직임이 없어요.</p>
        )}
      </section>
    </PageShell>
  );
}
