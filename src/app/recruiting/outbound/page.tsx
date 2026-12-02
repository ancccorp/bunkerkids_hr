import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, ExternalLink, MessageSquareText } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { eventsBetween, loadRecruiting, outboundBetween } from "@/lib/recruiting-db";
import { getMeetings } from "@/lib/calendar";
import { slackReady } from "@/lib/slack";
import { STAGES } from "@/lib/recruiting";
import { CHANNEL_NAME, CHANNELS, channelOf, daysIn, kstToday, matchApplicant, periodOf, weekday, type Channel, type ChannelOrOther } from "@/lib/ta";
import { saveOutboundWeek } from "@/app/actions";
import { PageShell } from "@/components/ui";

export const metadata = { title: "아웃바운드 · TA" };

const STEPS = ["발송", "미팅", "지원", "최종합격"] as const;
const CH_COLOR: Record<ChannelOrOther, string> = {
  linkedin: "#257de0", remember: "#f47230", referral: "#00b894", headhunter: "#6a4ce2", inbound: "#98a2b3", unknown: "#d0d5dd",
};
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");

export default async function OutboundPage({ searchParams }: { searchParams: Promise<{ m?: string; w?: string; all?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const today = kstToday();
  const ok = (v?: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? v! : today);
  const month = periodOf("month", ok(sp.m));
  const week = periodOf("week", ok(sp.w));
  const showAll = sp.all === "1";

  const [monthCounts, weekCounts, cal, data, monthEvents] = await Promise.all([
    outboundBetween(month.start, month.end),
    outboundBetween(week.start, week.end),
    getMeetings(),
    loadRecruiting({ includeClosed: true }),
    eventsBetween(month.start, month.end),
  ]);
  const jobTitle = new Map(data.jobs.map((j) => [j.id, j.title]));
  const apps = data.applicants.map((a) => ({ ...a, jobTitle: jobTitle.get(a.jobId) ?? "" }));
  const meetings = cal.meetings.filter((m) => m.date >= month.start && m.date <= month.end);

  // 채널별 퍼널 (같은 사람의 흐름): 발송(입력) → 미팅(이 달 캘린더, 사람 기준) → 그중 나인하이어 지원 → 그중 입사확정
  const matched = meetings.map((m) => ({ m, a: matchApplicant(m, apps) }));
  const row = (c: Channel) => {
    const sent = monthCounts.filter((x) => x.channel === c).reduce((s, x) => s + x.count, 0);
    const people = new Map<string, (typeof apps)[number] | null>();
    for (const x of matched) if (x.m.channel === c) people.set(x.m.name || x.m.title, people.get(x.m.name || x.m.title) ?? x.a);
    const linked = [...people.values()].filter((a): a is (typeof apps)[number] => !!a);
    // 참고: 나인하이어 지원경로가 이 채널인 이 달 지원자·입사확정 (미팅 여부와 무관)
    const srcApplied = apps.filter((a) => channelOf(a.source) === c && a.appliedAt >= month.start && a.appliedAt <= month.end).length;
    const srcHired = monthEvents.filter((e) => e.kind === "stage" && e.stage === "hired" && channelOf(e.source) === c).length;
    return { c, v: [sent, people.size, linked.length, linked.filter((a) => a.status === "hired").length], srcApplied, srcHired };
  };
  const rows = CHANNELS.map((c) => row(c.key));
  const total = STEPS.map((_, i) => rows.reduce((s, r) => s + r.v[i], 0));
  const maxTotal = Math.max(1, total[0]);

  const metPeople = new Map<string, boolean>();
  for (const x of matched) if (x.m.channel !== "inbound") metPeople.set(x.m.name || x.m.title, metPeople.get(x.m.name || x.m.title) || !!x.a);
  const metApplied = [...metPeople.values()].filter(Boolean).length;
  const formats = new Map<string, number>();
  for (const m of meetings) formats.set(m.format, (formats.get(m.format) ?? 0) + 1);
  const list = showAll ? matched : matched.filter((x) => x.m.channel !== "inbound");

  const href = (o: { m?: string; w?: string; all?: boolean }) =>
    `/recruiting/outbound?m=${o.m ?? month.start}&w=${o.w ?? week.start}${(o.all ?? showAll) ? "&all=1" : ""}`;
  const cell = (d: string, c: Channel) => weekCounts.find((x) => x.date === d && x.channel === c);
  const lastBy = weekCounts.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];

  return (
    <PageShell>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[clamp(28px,3.4vw,40px)] font-bold leading-tight tracking-[-0.02em]">{month.label} 아웃바운드</h1>
          <p className="mt-1 text-[15px] text-ink-600">
            콜드메시지 {total[0]}건 → 미팅 {total[1]}명 → 지원 {total[2]}명 → 최종합격 {total[3]}명
          </p>
        </div>
        <div className="flex items-center">
          <Link href={href({ m: month.prev })} className="btn-ghost h-9 w-9 p-0" aria-label="지난달">
            <ChevronLeft size={18} />
          </Link>
          <Link href={href({ m: today })} className="btn-ghost px-2">이번 달</Link>
          <Link href={href({ m: month.next })} className="btn-ghost h-9 w-9 p-0" aria-label="다음 달">
            <ChevronRight size={18} />
          </Link>
        </div>
      </div>

      {/* 전체 퍼널 */}
      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-ink-200 bg-ink-200 md:grid-cols-4">
        {STEPS.map((s, i) => (
          <div key={s} className="bg-white px-4 py-4">
            <div className="flex items-baseline justify-between text-[13px] text-ink-500">
              <span>{i === 3 ? <span className="rounded-[3px] bg-[#ffe600] px-1 text-ink-900">{s}</span> : s}</span>
              {i > 0 && <span className="tabular-nums">전 단계의 {pct(total[i], total[i - 1])}</span>}
            </div>
            <div className="mt-1 text-[30px] font-bold leading-tight tracking-tight tabular-nums">{total[i]}</div>
            <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-ink-100">
              {rows.map((r) => (
                <span key={r.c} style={{ width: `${(r.v[i] / maxTotal) * 100}%`, background: CH_COLOR[r.c] }} />
              ))}
            </div>
          </div>
        ))}
      </section>
      <p className="mt-2 text-[13px] text-ink-500">
        발송은 입력한 수, 미팅은 이 달 캘린더 &apos;[형식] 포지션 이름 - 채널&apos; 일정의 사람 수, 지원은 그중 나인하이어에 지원한 사람(이름으로 찾음), 최종합격은 그중 입사확정된 사람이에요.
      </p>

      {/* 채널별 */}
      <section className="mt-8">
        <h2 className="mb-3 text-xl font-bold tracking-[-0.01em]">채널별 전환</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink-900 text-ink-500">
                <th className="py-2 pr-2 text-left font-medium">채널</th>
                {STEPS.map((s, i) => (
                  <th key={s} className="whitespace-nowrap px-2 py-2 text-right font-medium">{s}{i > 0 && <span className="ml-1 font-normal text-ink-400">(전환)</span>}</th>
                ))}
                <th className="whitespace-nowrap border-l border-ink-100 px-2 py-2 text-right font-medium text-ink-400">지원경로 기준 지원 · 입사</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.c} className="border-b border-ink-100">
                  <td className="py-2.5 pr-2">
                    <span className="flex items-center gap-2 font-medium">
                      <i className="h-2.5 w-2.5 rounded-[3px]" style={{ background: CH_COLOR[r.c] }} />
                      {CHANNEL_NAME[r.c]}
                    </span>
                  </td>
                  {r.v.map((v, i) => (
                    <td key={i} className={`whitespace-nowrap px-2 py-2.5 text-right tabular-nums ${i === 3 && v ? "font-bold" : ""}`}>
                      {v}
                      {i > 0 && <span className="ml-1.5 text-ink-400">{pct(v, r.v[i - 1])}</span>}
                    </td>
                  ))}
                  <td className="whitespace-nowrap border-l border-ink-100 px-2 py-2.5 text-right tabular-nums text-ink-500">
                    {r.srcApplied} · {r.srcHired}
                  </td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="py-2.5 pr-2">합계</td>
                {total.map((v, i) => (
                  <td key={i} className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums">
                    {v}
                    {i > 0 && <span className="ml-1.5 font-normal text-ink-400">{pct(v, total[i - 1])}</span>}
                  </td>
                ))}
                <td className="whitespace-nowrap border-l border-ink-100 px-2 py-2.5 text-right font-normal tabular-nums text-ink-500">
                  {rows.reduce((s, r) => s + r.srcApplied, 0)} · {rows.reduce((s, r) => s + r.srcHired, 0)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <div className="mt-9 grid gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
        {/* 발송 수 입력 */}
        <section className="min-w-0">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <h2 className="text-xl font-bold tracking-[-0.01em]">콜드메시지 발송 수</h2>
            <div className="flex items-center text-sm">
              <Link href={href({ w: week.prev })} className="btn-ghost h-8 w-8 p-0" aria-label="지난주">
                <ChevronLeft size={16} />
              </Link>
              <span className="px-1 tabular-nums text-ink-600">{week.label}</span>
              <Link href={href({ w: week.next })} className="btn-ghost h-8 w-8 p-0" aria-label="다음 주">
                <ChevronRight size={16} />
              </Link>
            </div>
          </div>
          <form action={saveOutboundWeek} className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-ink-50 text-xs text-ink-500">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">날짜</th>
                    {CHANNELS.map((c) => (
                      <th key={c.key} className="px-1.5 py-2 text-center font-medium">{c.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {daysIn(week).map((d) => {
                    const off = ["토", "일"].includes(weekday(d));
                    return (
                      <tr key={d} className={`border-t border-ink-100 ${d === today ? "bg-[#fffbd6]" : ""}`}>
                        <td className={`whitespace-nowrap px-3 py-1.5 tabular-nums ${off ? "text-ink-400" : ""}`}>
                          {+d.slice(5, 7)}.{+d.slice(8)} ({weekday(d)})
                        </td>
                        {CHANNELS.map((c) => (
                          <td key={c.key} className="px-1.5 py-1.5">
                            <input
                              name={`n:${d}:${c.key}`}
                              type="number"
                              inputMode="numeric"
                              min={0}
                              max={9999}
                              defaultValue={cell(d, c.key)?.count ?? ""}
                              aria-label={`${d} ${c.name}`}
                              className="input h-9 min-w-[4.5rem] px-2 text-right tabular-nums"
                            />
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 px-3 py-2.5">
              <span className="text-[13px] text-ink-500">
                {lastBy ? `마지막 입력 ${lastBy.updatedAt} · ${lastBy.updatedBy}` : "빈칸은 입력하지 않은 날이에요."}
              </span>
              <button className="btn-primary">이번 주 저장</button>
            </div>
          </form>
          <p className="mt-2 flex items-start gap-1.5 text-[13px] text-ink-500">
            <MessageSquareText size={14} className="mt-0.5 shrink-0" />
            {slackReady()
              ? "평일 18시에 Slack으로 알림이 가요. 알림에 답장하면 여기에 바로 반영돼요."
              : <>Slack 알림은 아직 연결 전이에요. <Link href="/recruiting/settings" className="underline">설정</Link>에서 방법을 확인하세요.</>}
          </p>
        </section>

        {/* 미팅 목록 */}
        <section className="min-w-0">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <h2 className="text-xl font-bold tracking-[-0.01em]">미팅 ({meetings.length})</h2>
            <Link href={href({ all: !showAll })} className="text-sm text-ink-500 underline-offset-2 hover:underline">
              {showAll ? "아웃바운드만 보기" : "인바운드 면접도 보기"}
            </Link>
          </div>
          <p className="mb-3 text-sm text-ink-600">
            아웃바운드로 만난 {metPeople.size}명 중 <b>{metApplied}명</b>이 나인하이어에 지원했어요.
            {[...formats].length > 0 && <span className="text-ink-400"> · {[...formats].sort((a, b) => b[1] - a[1]).map(([f, n]) => `${f} ${n}`).join(" · ")}</span>}
          </p>
          {cal.source === "none" ? (
            <div className="card flex flex-col items-start gap-2 p-5 text-sm text-ink-600">
              <CalendarDays size={18} className="text-ink-400" />
              Bob의 캘린더가 아직 연결되지 않았어요.
              <Link href="/recruiting/settings" className="btn-secondary">캘린더 연결하기</Link>
            </div>
          ) : (
            <>
              {cal.error && <p className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{cal.error}</p>}
              {cal.source === "demo" && <p className="mb-2 text-[13px] text-ink-500">체험판 예시 일정이에요. 설정에서 캘린더를 연결하면 실제 일정으로 바뀌어요.</p>}
              <div className="table-wrap">
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th className="px-3 py-2">날짜</th>
                      <th className="px-3 py-2">미팅</th>
                      <th className="px-3 py-2">채널</th>
                      <th className="px-3 py-2">나인하이어</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.slice().reverse().map(({ m, a }) => (
                      <tr key={m.uid + m.date} className="border-t border-ink-100 align-top">
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums text-ink-600">
                          {+m.date.slice(5, 7)}.{+m.date.slice(8)} ({weekday(m.date)})
                          <div className="text-[12px] text-ink-400">{m.time}</div>
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-ink-100 px-1.5 py-0.5 text-[11px] font-semibold text-ink-600">{m.format}</span>
                            <span className="font-medium">{m.position}</span>
                            <span className="font-semibold">{m.name}</span>
                          </div>
                          {(m.note || m.memo) && (
                            <div className="mt-0.5 text-[13px] text-ink-500">
                              {m.note}
                              {m.note && m.memo && " · "}
                              {m.memo}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <span className="flex items-center gap-1.5">
                            <i className="h-2 w-2 rounded-full" style={{ background: CH_COLOR[m.channel] }} />
                            {m.channelText || CHANNEL_NAME[m.channel]}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-[13px]">
                          {a ? (
                            <>
                              <div className="font-medium">
                                {a.status === "hired" ? (
                                  <span className="rounded-[3px] bg-[#ffe600] px-1">입사확정</span>
                                ) : a.status === "rejected" || a.status === "withdrawn" ? (
                                  <span className="text-ink-400">{a.status === "rejected" ? "불합격" : "포기"} ({STAGES.find((s) => s.key === a.stage)?.name})</span>
                                ) : (
                                  STAGES.find((s) => s.key === a.stage)?.name
                                )}
                              </div>
                              <div className="text-ink-500">{a.jobTitle}</div>
                            </>
                          ) : (
                            <span className="text-ink-400">아직 지원 전</span>
                          )}
                          {m.link && (
                            <a href={m.link} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-ink-500 hover:text-ink-900">
                              지원자 정보 <ExternalLink size={12} />
                            </a>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!list.length && (
                      <tr>
                        <td colSpan={4} className="px-3 py-6 text-center text-ink-400">이 달에는 &apos;[형식] 포지션 이름&apos; 형식의 일정이 없어요.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </PageShell>
  );
}
