// TA(채용) 보고서·아웃바운드: 기간 계산, 캘린더 일정 제목·iCal 해석, Slack 답장 해석. 순수 함수 (테스트 대상).
import { norm, type RecruitApplicant } from "./recruiting";

// ── 날짜 (한국 시간 기준) ───────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const utc = (s: string) => new Date(s + "T00:00:00Z");
export const addDaysISO = (s: string, n: number) => {
  const d = utc(s);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};

/** 서버(UTC)에서도 한국 날짜를 쓴다 */
export function kstToday(now = new Date()) {
  return iso(new Date(now.getTime() + 9 * 3600000));
}
export function kstStamp(now = new Date()) {
  const d = new Date(now.getTime() + 9 * 3600000);
  return `${iso(d)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export type PeriodKind = "month" | "week" | "day";
export type Period = { kind: PeriodKind; start: string; end: string; label: string; prev: string; next: string; key: string };

const DOW = ["일", "월", "화", "수", "목", "금", "토"];
export const weekday = (s: string) => DOW[utc(s).getUTCDay()];

/** 기준 날짜가 속한 기간. 월간 1일~말일, 주간 월~일, 일간 00~24시. end 는 포함 */
export function periodOf(kind: PeriodKind, anchor: string): Period {
  const d = utc(anchor);
  if (kind === "month") {
    const start = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`;
    const nextStart = iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)));
    const end = addDaysISO(nextStart, -1);
    return { kind, start, end, label: `${d.getUTCFullYear()}년 ${d.getUTCMonth() + 1}월`, prev: addDaysISO(start, -1), next: nextStart, key: start.slice(0, 7) };
  }
  if (kind === "week") {
    const start = addDaysISO(anchor, -((d.getUTCDay() + 6) % 7));
    const end = addDaysISO(start, 6);
    const md = (s: string) => `${+s.slice(5, 7)}.${+s.slice(8, 10)}`;
    return { kind, start, end, label: `${md(start)}(월) ~ ${md(end)}(일)`, prev: addDaysISO(start, -7), next: addDaysISO(start, 7), key: start };
  }
  return { kind, start: anchor, end: anchor, label: `${+anchor.slice(5, 7)}월 ${+anchor.slice(8, 10)}일 (${weekday(anchor)})`, prev: addDaysISO(anchor, -1), next: addDaysISO(anchor, 1), key: anchor };
}

export function daysIn(p: { start: string; end: string }) {
  const out: string[] = [];
  for (let s = p.start; s <= p.end; s = addDaysISO(s, 1)) out.push(s);
  return out;
}

// ── 아웃바운드 채널 ─────────────────────────────────────

export const CHANNELS = [
  { key: "linkedin", name: "링크드인" },
  { key: "remember", name: "리멤버" },
  { key: "referral", name: "레퍼럴" },
  { key: "headhunter", name: "헤드헌터" },
] as const;
export type Channel = (typeof CHANNELS)[number]["key"];
export type ChannelOrOther = Channel | "inbound" | "unknown";
export const CHANNEL_NAME: Record<ChannelOrOther, string> = {
  linkedin: "링크드인", remember: "리멤버", referral: "레퍼럴", headhunter: "헤드헌터", inbound: "인바운드", unknown: "미분류",
};

/** 캘린더 채널 표기·나인하이어 지원경로 → 채널. 원티드 등 채용 사이트는 인바운드 */
export function channelOf(text: string): ChannelOrOther {
  const t = norm(text);
  if (!t) return "unknown";
  if (/링크드인|linkedin/.test(t)) return "linkedin";
  if (/리멤버|remember/.test(t)) return "remember";
  if (/레퍼럴|referral|추천|지인|소개/.test(t)) return "referral";
  if (/헤드헌|서치펌|headhunt|^hh/.test(t)) return "headhunter";
  if (/원티드|wanted|잡코리아|사람인|홈페이지|채용사이트|로켓펀치|점핏|프로그래머스|잡플래닛|인크루트|자사/.test(t)) return "inbound";
  return "unknown";
}

/** Slack 답장 → 채널별 수량. "링크드인 12 리멤버 3 레퍼럴 1 헤드헌터 2" 또는 숫자 4개(순서대로) */
export function parseCountsMessage(text: string): Partial<Record<Channel, number>> {
  const out: Partial<Record<Channel, number>> = {};
  const words: [Channel, RegExp][] = [
    ["linkedin", /(링크드인|링드|linkedin|li)\s*[:=]?\s*(\d{1,4})/i],
    ["remember", /(리멤버|remember|rm)\s*[:=]?\s*(\d{1,4})/i],
    ["referral", /(레퍼럴|추천|referral|ref)\s*[:=]?\s*(\d{1,4})/i],
    ["headhunter", /(헤드헌터|헤드헌팅|headhunter|hh)\s*[:=]?\s*(\d{1,4})/i],
  ];
  for (const [k, re] of words) {
    const m = re.exec(text);
    if (m) out[k] = Number(m[2]);
  }
  if (!Object.keys(out).length) {
    const nums = (text.match(/\d{1,4}/g) ?? []).map(Number);
    if (nums.length === 4) CHANNELS.forEach((c, i) => (out[c.key] = nums[i]));
  }
  return out;
}

// ── 캘린더 일정 ─────────────────────────────────────────

export type Meeting = {
  uid: string;
  date: string; // YYYY-MM-DD (한국 시간)
  time: string; // HH:MM, 종일이면 ""
  format: string; // 커피챗, 콜스크리닝 …
  position: string;
  name: string;
  note: string; // 회사·기타 (괄호 안, 이름 뒤)
  channelText: string;
  channel: ChannelOrOther;
  title: string;
  attendees: number;
  memo: string; // 나인하이어 일정의 '내부 메모'
  link: string; // 나인하이어 지원자 링크 (https 만)
};

const NOT_NAME = new Set(["지원자", "일정", "대표", "면접", "미팅", "인터뷰", "후보자", "커피챗", "점심", "저녁", "통화"]);

/** '[미팅형식] 포지션 성함 - 채널' 해석. 형식이 없으면 null */
export function parseMeetingTitle(title: string) {
  const m = /^\s*\[([^\]]{1,20})\]\s*(.*)$/.exec(title);
  if (!m) return null;
  const format = m[1].trim();
  let rest = m[2].trim();
  let channelText = "";
  const dash = rest.lastIndexOf(" - ");
  if (dash >= 0) {
    channelText = rest.slice(dash + 3).trim();
    rest = rest.slice(0, dash).trim();
  }
  const notes: string[] = [];
  rest = rest.replace(/\(([^)]*)\)/g, (_, x: string) => (notes.push(x.trim()), " ")).replace(/\s+/g, " ").trim();
  const tokens = rest.split(" ").filter(Boolean);
  const i = tokens.findIndex((t) => /^[가-힣]{2,4}$/.test(t) && !NOT_NAME.has(t));
  let position = "";
  let name = "";
  if (i >= 0) {
    name = tokens[i];
    position = tokens.slice(0, i).join(" ");
    notes.unshift(...tokens.slice(i + 1));
  } else {
    // 영문 이름 등: 첫 단어를 포지션, 나머지를 이름으로
    position = tokens[0] ?? "";
    name = tokens.slice(1).join(" ");
  }
  return { format, position, name, note: notes.filter(Boolean).join(", "), channelText, channel: channelOf(channelText) };
}

/** iCal(ics) 텍스트 → 형식이 붙은 일정 목록 */
export function parseIcs(text: string): Meeting[] {
  const lines = text.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
  const out: Meeting[] = [];
  let ev: Record<string, string> | null = null;
  let attendees = 0;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      ev = {};
      attendees = 0;
    } else if (line === "END:VEVENT" && ev) {
      const m = ev.SUMMARY ? parseMeetingTitle(ev.SUMMARY) : null;
      const when = icsDate(ev.DTSTART ?? "", ev.DTSTART_PARAMS ?? "");
      if (m && when && ev.STATUS !== "CANCELLED") {
        const desc = ev.DESCRIPTION ?? "";
        out.push({ uid: ev.UID ?? `${when.date}-${ev.SUMMARY}`, ...when, ...m, title: ev.SUMMARY!, attendees, ...detailsOf(desc) });
      }
      ev = null;
    } else if (ev) {
      const c = line.indexOf(":");
      if (c < 0) continue;
      const [name, ...params] = line.slice(0, c).split(";");
      const value = line.slice(c + 1);
      if (name === "ATTENDEE") attendees++;
      else if (["SUMMARY", "DESCRIPTION", "UID", "STATUS", "DTSTART"].includes(name)) {
        ev[name] = name === "DTSTART" ? value : unescapeIcs(value);
        if (name === "DTSTART") ev.DTSTART_PARAMS = params.join(";");
      }
    }
  }
  return out.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

const unescapeIcs = (v: string) => v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");

function icsDate(v: string, params: string): { date: string; time: string } | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?/.exec(v);
  if (!m) return null;
  if (!m[4]) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: "" };
  if (m[7] === "Z" || /TZID=(UTC|GMT|Etc\/UTC)/i.test(params)) {
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) + 9 * 3600000);
    return { date: iso(d), time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` };
  }
  // TZID=Asia/Seoul 또는 지역 시각: 그대로 (Bob 의 캘린더는 한국 시간)
  return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}` };
}

/** 나인하이어 일정 설명에서 지원자 링크와 내부 메모만 뽑는다 (HTML 제거) */
export function detailsOf(desc: string) {
  const link = /href="(https:\/\/[^"]*ninehire[^"]*)"[^>]*>\s*지원자/i.exec(desc)?.[1] ?? "";
  const text = desc.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
  const memo = (/내부\s*메모\s*:?\s*([\s\S]*)$/.exec(text)?.[1] ?? "").replace(/-{5,}/g, "").trim().slice(0, 300);
  return { link, memo };
}

/** 미팅한 사람을 나인하이어 지원자와 이름으로 잇는다 (여러 명이면 포지션이 비슷한 쪽) */
export function matchApplicant<T extends RecruitApplicant & { jobTitle?: string }>(m: Pick<Meeting, "name" | "position">, apps: T[]): T | null {
  const n = norm(m.name);
  if (!n) return null;
  const same = apps.filter((a) => norm(a.name) === n);
  if (same.length <= 1) return same[0] ?? null;
  const p = norm(m.position);
  return same.find((a) => p && norm(a.jobTitle ?? "").includes(p)) ?? same[0];
}

// ── 체험판 예시 ─────────────────────────────────────────

export function sampleOutbound(today: string, days = 75) {
  let s = 7;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const rows: { date: string; channel: Channel; count: number }[] = [];
  for (let i = days; i >= 1; i--) {
    const date = addDaysISO(today, -i);
    const dow = utc(date).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    rows.push({ date, channel: "linkedin", count: Math.round(6 + r() * 14) });
    rows.push({ date, channel: "remember", count: Math.round(2 + r() * 8) });
    if (r() < 0.35) rows.push({ date, channel: "referral", count: Math.round(1 + r() * 2) });
    rows.push({ date, channel: "headhunter", count: Math.round(r() * 3) });
  }
  return rows;
}

/** 체험판 캘린더: 일부는 예시 지원자와 이름이 같아 '지원까지 이어진' 흐름이 보이게 한다 */
export function sampleMeetings(today: string, apps: (RecruitApplicant & { jobTitle: string })[]): Meeting[] {
  let s = 11;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const fmts = ["커피챗", "커피챗", "비대면", "콜스크리닝", "점심", "직무인터뷰"];
  const pos = ["PM", "FE", "BE", "PD", "TA", "BD", "CX매니저"];
  const chan = ["링크드인", "링크드인", "리멤버", "사내추천", "헤드헌터", "원티드"];
  const cos = ["", "", "토스", "당근", "뤼튼", "스캐터랩", "매치그룹"];
  const sur = "김이박최정강조윤장임한오서신권".split("");
  const giv = "민서지현우준윤아하은도영수진".split("");
  const outbound = apps.filter((a) => channelOf(a.source) !== "inbound" && channelOf(a.source) !== "unknown");
  const out: Meeting[] = [];
  for (let i = 0; i < 70; i++) {
    const date = addDaysISO(today, -Math.floor(r() * 70));
    const dow = utc(date).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const linked = outbound.length && r() < 0.35 ? pick(outbound) : null;
    const format = pick(fmts);
    const position = linked ? linked.jobTitle.split(" ")[0].replace(/\(.*\)/, "") : pick(pos);
    const name = linked ? linked.name : pick(sur) + pick(giv) + pick(giv);
    const channelText = linked ? (channelOf(linked.source) === "referral" ? "사내추천" : linked.source) : pick(chan);
    const co = pick(cos);
    const title = `[${format}] ${position} ${name}${co ? `(${co})` : ""} - ${channelText}`;
    out.push({
      uid: `demo-${i}`, date, time: `${pad(10 + Math.floor(r() * 9))}:${r() < 0.5 ? "00" : "30"}`,
      format, position, name, note: co, channelText, channel: channelOf(channelText), title, attendees: 1 + Math.floor(r() * 3),
      memo: format === "콜스크리닝" ? "이직 사유와 희망 처우 확인" : "", link: "",
    });
  }
  return out.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}
