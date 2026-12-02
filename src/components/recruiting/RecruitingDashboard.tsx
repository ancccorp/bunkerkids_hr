"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { updateRecruitJob } from "@/app/actions";
import { STAGE_INDEX, STAGES, STUCK_DAYS, type RecruitApplicant, type RecruitJob } from "@/lib/recruiting";

/** 공고 색: 검증된 범주형 팔레트, 공고 순서대로 고정 (필터로 숨겨도 색이 바뀌지 않는다) */
const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const HIRE = "#ffe600";
const WARN = "#fbb315";

const dayMs = 86400000;
const parse = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : NaN;
};
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");

export function RecruitingDashboard({
  jobs,
  applicants,
  today,
  header,
  canEdit = false,
}: {
  jobs: RecruitJob[];
  applicants: RecruitApplicant[];
  today: string;
  header: React.ReactNode;
  canEdit?: boolean;
}) {
  const [off, setOff] = useState<Set<string>>(new Set());
  const [stuckOnly, setStuckOnly] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const t0 = parse(today);
  const days = (s: string) => {
    const t = parse(s);
    return isNaN(t) ? 0 : Math.max(0, Math.round((t0 - t) / dayMs));
  };
  const color = (jobId: string) => SERIES[Math.max(0, jobs.findIndex((j) => j.id === jobId)) % SERIES.length];
  const jobById = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs]);

  const vis = jobs.filter((j) => !off.has(j.id));
  const apps = applicants.filter((a) => !off.has(a.jobId) && STAGE_INDEX[a.stage] !== undefined);
  const reached = STAGES.map((_, s) => vis.map((j) => apps.filter((a) => a.jobId === j.id && STAGE_INDEX[a.stage] >= s).length));
  const totals = reached.map((r) => r.reduce((x, y) => x + y, 0));

  const active = apps.filter((a) => a.status === "active");
  const hired = apps.filter((a) => a.status === "hired" || a.stage === "hired").length;
  const wk = apps.filter((a) => days(a.appliedAt) < 7).length;
  const prevWk = apps.filter((a) => days(a.appliedAt) >= 7 && days(a.appliedAt) < 14).length;
  const interview = apps.filter((a) => STAGE_INDEX[a.stage] >= 2).length;
  const isStuck = (a: RecruitApplicant) => a.status === "active" && a.stage !== "hired" && days(a.stageSince || a.appliedAt) >= STUCK_DAYS;
  const stuck = active.filter(isStuck).length;
  const hc = vis.reduce((n, j) => n + (j.headcount || 0), 0);

  const toggle = (id: string) =>
    setOff((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else if (n.size < jobs.length - 1) n.add(id); // 최소 하나는 남긴다
      return n;
    });

  if (!jobs.length) {
    return (
      <>
        {header}
        <div className="card flex flex-col items-center gap-2 px-6 py-16 text-center">
          <p className="text-lg font-semibold">아직 채용 데이터가 없어요</p>
          <p className="max-w-md text-sm text-ink-500">
            나인하이어에서 지원자 목록을 엑셀로 내려받아 오른쪽 위 <b>엑셀 업로드</b>로 올려 주세요. 공고별 파이프라인이 하나로 합쳐져 보여요.
          </p>
        </div>
      </>
    );
  }

  const kpis = [
    { label: "진행 중 공고", value: vis.length, sub: hc ? `채용 목표 ${hc}명` : `공고당 평균 ${vis.length ? Math.round(apps.length / vis.length) : 0}명 지원` },
    { label: "진행 중 지원자", value: active.length, sub: `면접 이상 ${active.filter((a) => STAGE_INDEX[a.stage] >= 2).length}명` },
    { label: "최근 7일 신규 지원", value: wk, sub: `${wk - prevWk >= 0 ? "+" : "−"}${Math.abs(wk - prevWk)} 지난주 대비` },
    { label: "서류 → 면접 전환", value: pct(interview, apps.length), sub: `${interview} / ${apps.length}명` },
    { label: "입사 확정", value: hired, sub: hc ? `목표 ${hc}명 중` : `지원 대비 ${apps.length ? ((hired / apps.length) * 100).toFixed(1) : 0}%` },
  ];

  return (
    <>
      {header}
      <p className="-mt-3 mb-5 text-[15px] text-ink-600">
        공고 {vis.length}개, 진행 중 {active.length}명. {hc ? `목표 ${hc}명 중 ${hired}명 입사 확정이에요.` : `지금까지 ${hired}명 입사 확정이에요.`}
      </p>

      {/* 핵심 지표 */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-ink-200 bg-ink-200 sm:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => (
          <div key={k.label} className="bg-white px-4 py-3.5">
            <div className="text-[13px] text-ink-500">{k.label}</div>
            <div className="mt-0.5 text-[28px] font-bold leading-tight tracking-tight tabular-nums">{k.value}</div>
            <div className="truncate text-xs text-ink-500">{k.sub}</div>
          </div>
        ))}
        <button
          type="button"
          aria-pressed={stuckOnly}
          onClick={() => setStuckOnly((v) => !v)}
          title={`같은 단계에 ${STUCK_DAYS}일 이상 머문 지원자만 보드에 표시`}
          className={`px-4 py-3.5 text-left transition-colors ${stuckOnly ? "bg-ink-50 shadow-[inset_0_-3px_0_#fbb315]" : "bg-white hover:bg-ink-50"}`}
        >
          <div className="flex items-center gap-1.5 text-[13px] text-ink-500">
            <span className="h-2 w-2 rounded-full" style={{ background: WARN }} />
            {STUCK_DAYS}일+ 정체
          </div>
          <div className="mt-0.5 text-[28px] font-bold leading-tight tracking-tight tabular-nums">{stuck}</div>
          <div className="truncate text-xs text-ink-500">{stuckOnly ? "보드: 정체만 보는 중" : "눌러서 보드에서 보기"}</div>
        </button>
      </div>

      {/* 합류 흐름 */}
      <section className="mt-9">
        <h2 className="text-xl font-bold tracking-[-0.01em]">
          {vis.length}개 공고, 지원 {totals[0]}명이 하나로 모여 {totals[STAGES.length - 1]}명 입사 확정
        </h2>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="공고 필터">
          {jobs.map((j) => {
            const on = !off.has(j.id);
            return (
              <button
                key={j.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(j.id)}
                className={`inline-flex min-h-9 items-center gap-2 rounded-full border border-ink-200 bg-white px-3 text-sm hover:border-ink-400 ${on ? "" : "opacity-45"}`}
              >
                <i className="h-2.5 w-2.5 rounded-[3px]" style={on ? { background: color(j.id) } : { boxShadow: "inset 0 0 0 2px #98a2b3" }} />
                {j.title}
                <span className="tabular-nums text-ink-500">{applicants.filter((a) => a.jobId === j.id).length}</span>
              </button>
            );
          })}
        </div>
        <Flow vis={vis} reached={reached} totals={totals} color={color} />
        <p className="mt-1 text-sm text-ink-500">
          막대 높이는 그 단계까지 올라온 누적 인원(불합격 포함)입니다. 색은 공고, 단계 사이 숫자는 직전 단계 대비 통과율이에요.
        </p>
      </section>

      {/* 통합 칸반 */}
      <section className="mt-9">
        <h2 className="text-xl font-bold tracking-[-0.01em]">{stuckOnly ? `${STUCK_DAYS}일 이상 같은 단계에 머문 지원자` : "지금 진행 중인 지원자"}</h2>
        <div className="-mx-4 mt-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
          <div className="grid grid-cols-[repeat(6,minmax(208px,1fr))] gap-2.5">
            {STAGES.map((s, i) => {
              let list = apps
                .filter((a) => a.stage === s.key && (a.status === "active" || a.status === "hired"))
                .map((a) => ({ ...a, d: days(a.stageSince || a.appliedAt) }));
              if (stuckOnly) list = list.filter((a) => i < 5 && a.d >= STUCK_DAYS);
              list.sort((a, b) => b.d - a.d);
              const cap = expanded.has(s.key) ? list.length : 6;
              return (
                <div key={s.key} className="flex flex-col gap-2 rounded-xl bg-ink-100 p-2.5">
                  <div className="flex items-baseline justify-between px-0.5 pb-1">
                    <b className="rounded-[3px] px-1 text-[15px]" style={i === 5 ? { background: HIRE } : undefined}>
                      {s.name}
                    </b>
                    <span className="text-xl font-bold tabular-nums">{list.length}</span>
                  </div>
                  {list.slice(0, cap).map((a) => (
                    <div key={a.id} className="rounded-lg border border-ink-200 bg-white px-2.5 py-2 text-sm leading-snug">
                      <div className="flex justify-between gap-2 font-medium">
                        <span className="truncate">{a.name}</span>
                        {i < 5 && a.d >= STUCK_DAYS ? (
                          <span className="flex shrink-0 items-center gap-1 whitespace-nowrap tabular-nums">
                            <i className="h-2 w-2 rounded-full" style={{ background: WARN }} />
                            {a.d}일
                          </span>
                        ) : (
                          <span className="shrink-0 font-normal tabular-nums text-ink-400">{a.d}일</span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[13px] text-ink-500">
                        <i className="h-2 w-2 shrink-0 rounded-sm" style={{ background: color(a.jobId) }} />
                        <span className="truncate">{jobById.get(a.jobId)?.title}</span>
                      </div>
                      <div className="mt-1 flex justify-between gap-2 text-[13px] text-ink-500">
                        <span className="truncate">{a.stepLabel || s.name}</span>
                        <span className="shrink-0">{a.source}</span>
                      </div>
                    </div>
                  ))}
                  {!list.length && <div className="px-0.5 py-2 text-[13px] text-ink-400">{stuckOnly ? "정체된 지원자가 없어요." : "아직 없어요."}</div>}
                  {list.length > cap && (
                    <button
                      type="button"
                      className="min-h-9 rounded-lg border border-dashed border-ink-400 text-[13px] text-ink-500 hover:bg-white"
                      onClick={() => setExpanded((e) => new Set(e).add(s.key))}
                    >
                      +{list.length - cap}명 더 보기
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 공고별 퍼널 + 지원 경로 */}
      <section className="mt-9 grid gap-8 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <h2 className="mb-3 text-xl font-bold tracking-[-0.01em]">공고별 퍼널</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ink-900 text-ink-500">
                  <th className="py-2 pr-2 text-left font-medium">공고</th>
                  {["지원", "서류통과", "면접", "처우", "입사", "진행 중"].map((h) => (
                    <th key={h} className="whitespace-nowrap px-1.5 py-2 text-right font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {vis.map((j) => {
                  const a = apps.filter((v) => v.jobId === j.id);
                  const r = (c: number) => a.filter((v) => STAGE_INDEX[v.stage] >= c).length;
                  const meta = [j.team, `첫 지원 ${days(j.openedAt)}일 전`, j.headcount ? `목표 ${j.headcount}명` : ""].filter(Boolean).join(" · ");
                  return (
                    <tr key={j.id} className="border-b border-ink-100 align-top">
                      <td className="py-2.5 pr-2">
                        <div className="flex items-center gap-2 font-medium">
                          <i className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: color(j.id) }} />
                          {j.title}
                          {canEdit && <JobEditor job={j} />}
                        </div>
                        <div className="ml-[18px] text-[13px] text-ink-500">{meta}</div>
                      </td>
                      {[0, 2, 3, 4, 5].map((c) => (
                        <td key={c} className={`px-1.5 py-2.5 text-right tabular-nums ${c === 5 && r(5) ? "font-bold" : ""}`}>{r(c)}</td>
                      ))}
                      <td className="px-1.5 py-2.5 text-right tabular-nums">{a.filter((v) => v.status === "active").length}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div className="min-w-0">
          <h2 className="mb-3 text-xl font-bold tracking-[-0.01em]">지원 경로</h2>
          <Sources apps={apps} />
          <p className="mt-2 text-sm text-ink-500">굵은 숫자는 지원자 수, 괄호는 면접까지 간 인원입니다.</p>
        </div>
      </section>
    </>
  );
}

function Sources({ apps }: { apps: RecruitApplicant[] }) {
  const by = new Map<string, { n: number; i: number }>();
  for (const a of apps) {
    const k = a.source || "기타";
    const v = by.get(k) ?? { n: 0, i: 0 };
    v.n++;
    if (STAGE_INDEX[a.stage] >= 2) v.i++;
    by.set(k, v);
  }
  const list = [...by].sort((a, b) => b[1].n - a[1].n);
  const max = Math.max(1, ...list.map((v) => v[1].n));
  if (!list.length) return <p className="text-sm text-ink-400">지원자가 없어요.</p>;
  return (
    <div className="grid gap-2.5">
      {list.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[6.5em_minmax(0,1fr)_auto] items-center gap-2.5 text-sm">
          <span className="truncate">{k}</span>
          <span className="h-3.5 rounded-r bg-ink-100">
            <span className="block h-full rounded-r bg-ink-900" style={{ width: `${(v.n / max) * 100}%` }} />
          </span>
          <span className="whitespace-nowrap tabular-nums text-ink-500">
            <b className="text-ink-900">{v.n}</b> ({v.i})
          </span>
        </div>
      ))}
    </div>
  );
}

/** 단계별 누적 인원을 공고별로 쌓은 막대 + 공고별 리본. 모든 공고가 입사확정으로 합쳐진다. */
function Flow({
  vis,
  reached,
  totals,
  color,
}: {
  vis: RecruitJob[];
  reached: number[][];
  totals: number[];
  color: (id: string) => string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { w: W, h: H } = size;
  const N = STAGES.length;
  const narrow = W < 560;
  const bw = narrow ? 14 : 22;
  const mt = 70;
  const mb = 8;
  const gap = 2;
  const step = (W - bw - 4) / (N - 1);
  const cx = (i: number) => 2 + i * step;
  const k = (H - mt - mb - gap * Math.max(0, vis.length - 1)) / Math.max(1, totals[0]);
  const seg = reached.map((row) => {
    const nz = row.filter((v) => v > 0).length;
    const h = row.reduce((s, v) => s + v * k, 0) + gap * Math.max(0, nz - 1);
    let y = mt + (H - mt - mb - h) / 2;
    return row.map((v) => {
      const o = { y0: y, y1: y + v * k };
      y += v * k + (v > 0 ? gap : 0);
      return o;
    });
  });
  const show = (e: React.PointerEvent, text: string) => setTip({ x: e.clientX, y: e.clientY, text });
  const halo = { paintOrder: "stroke", stroke: "#fff", strokeWidth: 4 } as const;

  return (
    <div ref={box} className="relative mt-2 h-[clamp(300px,36vw,420px)]" onPointerLeave={() => setTip(null)}>
      {W > 0 && (
        <svg width={W} height={H} className="absolute inset-0" role="img" aria-label="단계별 통과 인원 흐름">
          {STAGES.slice(0, -1).map((st, i) => (
            <g key={`ribbons-${st.key}`}>
            {vis.map((j, ji) => {
              if (!reached[i][ji]) return null;
              const a = seg[i][ji];
              const b = seg[i + 1][ji];
              const x1 = cx(i) + bw;
              const x2 = cx(i + 1);
              const xm = (x1 + x2) / 2;
              const text = `${j.title}: ${STAGES[i].name} ${reached[i][ji]}명 → ${STAGES[i + 1].name} ${reached[i + 1][ji]}명 (${pct(reached[i + 1][ji], reached[i][ji])})`;
              return (
                <path
                  key={`r${i}-${j.id}`}
                  d={`M${x1} ${a.y0}C${xm} ${a.y0} ${xm} ${b.y0} ${x2} ${b.y0}L${x2} ${b.y1}C${xm} ${b.y1} ${xm} ${a.y1} ${x1} ${a.y1}Z`}
                  fill={color(j.id)}
                  fillOpacity={0.22}
                  onPointerMove={(e) => show(e, text)}
                />
              );
            })}
            </g>
          ))}
          {STAGES.map((s, i) => {
            const anchor = i === 0 ? "start" : i === N - 1 ? "end" : "middle";
            const tx = i === 0 ? cx(i) : i === N - 1 ? cx(i) + bw : cx(i) + bw / 2;
            const label = narrow ? s.short : s.name;
            const pillW = narrow ? 40 : 70;
            return (
              <g key={s.key}>
                {vis.map((j, ji) =>
                  reached[i][ji] ? (
                    <rect
                      key={j.id}
                      x={cx(i)}
                      y={seg[i][ji].y0}
                      width={bw}
                      height={Math.max(1, seg[i][ji].y1 - seg[i][ji].y0)}
                      rx={2}
                      fill={color(j.id)}
                      onPointerMove={(e) => show(e, `${j.title} · ${s.name}까지 ${reached[i][ji]}명`)}
                    />
                  ) : null,
                )}
                {i === N - 1 && <rect x={cx(i) + bw - pillW} y={5} width={pillW} height={22} rx={3} fill={HIRE} />}
                <text
                  x={i === N - 1 ? tx - 6 : tx}
                  y={21}
                  textAnchor={anchor}
                  fontSize={narrow ? 13 : 14}
                  fill={i === N - 1 ? "#101828" : "#667085"}
                  fontWeight={i === N - 1 ? 600 : 400}
                >
                  {label}
                </text>
                <text x={tx} y={52} textAnchor={anchor} fontSize={narrow ? 20 : 26} fontWeight={700} fill="#101828" style={halo}>
                  {totals[i]}
                </text>
                {i > 0 && !narrow && (
                  <text x={(cx(i - 1) + bw + cx(i)) / 2} y={52} textAnchor="middle" fontSize={13} fill="#667085" style={halo}>
                    {pct(totals[i], totals[i - 1])}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {tip && (
        <div
          className="pointer-events-none fixed z-50 max-w-[260px] rounded-md bg-ink-900 px-2.5 py-1.5 text-[13px] leading-snug text-white"
          style={{ left: Math.min(tip.x + 14, (typeof window !== "undefined" ? window.innerWidth : 9999) - 270), top: tip.y + 16 }}
        >
          {tip.text}
        </div>
      )}
    </div>
  );
}

/** 엑셀에 없는 공고 정보(팀, 채용 목표 인원)를 관리자가 채운다. */
function JobEditor({ job }: { job: RecruitJob }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" className="btn-ghost h-7 w-7 p-0 text-ink-400" onClick={() => setOpen(true)} title="팀·채용 목표 수정" aria-label={`${job.title} 팀·채용 목표 수정`}>
        <Pencil size={13} />
      </button>
    );
  return (
    <form
      action={async (f) => {
        await updateRecruitJob(f);
        setOpen(false);
      }}
      className="ml-1 flex flex-wrap items-center gap-1.5 font-normal"
    >
      <input type="hidden" name="id" value={job.id} />
      <input name="team" defaultValue={job.team} placeholder="팀" className="input h-8 w-24" aria-label="팀" />
      <input name="headcount" type="number" min={0} max={999} defaultValue={job.headcount || ""} placeholder="목표" className="input h-8 w-20" aria-label="채용 목표 인원" />
      <button className="btn-primary h-8 px-2.5">저장</button>
      <button type="button" className="btn-ghost h-8 px-2" onClick={() => setOpen(false)}>
        취소
      </button>
    </form>
  );
}
