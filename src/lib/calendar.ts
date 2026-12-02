import "server-only";
import { isDemo } from "./demo";
import { taSetting, loadRecruiting } from "./recruiting-db";
import { kstToday, parseIcs, sampleMeetings, type Meeting } from "./ta";

declare global {
  // eslint-disable-next-line no-var
  var __icsCache: { url: string; at: number; meetings: Meeting[] } | undefined;
}

const TTL = 10 * 60 * 1000; // 10분

export type MeetingsResult = { meetings: Meeting[]; source: "ics" | "demo" | "none"; error?: string; fetchedAt?: number };

/** Bob 캘린더의 비공개 iCal 주소에서 '[형식] 포지션 이름 - 채널' 일정을 읽는다. 10분 캐시. */
export async function getMeetings(opts: { fresh?: boolean } = {}): Promise<MeetingsResult> {
  const url = await taSetting("ta_calendar_ics");
  if (!url) {
    if (isDemo()) {
      const { jobs, applicants } = await loadRecruiting();
      const titles = new Map(jobs.map((j) => [j.id, j.title]));
      return { meetings: sampleMeetings(kstToday(), applicants.map((a) => ({ ...a, jobTitle: titles.get(a.jobId) ?? "" }))), source: "demo" };
    }
    return { meetings: [], source: "none" };
  }
  const c = globalThis.__icsCache;
  if (!opts.fresh && c && c.url === url && Date.now() - c.at < TTL) return { meetings: c.meetings, source: "ics", fetchedAt: c.at };
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`캘린더 주소가 응답하지 않아요 (HTTP ${res.status}). 주소를 다시 복사해 넣어 주세요.`);
    const text = await res.text();
    if (!text.includes("BEGIN:VCALENDAR")) throw new Error("iCal 형식이 아니에요. '비공개 주소(iCal 형식)'를 넣어 주세요.");
    const meetings = parseIcs(text);
    globalThis.__icsCache = { url, at: Date.now(), meetings };
    return { meetings, source: "ics", fetchedAt: Date.now() };
  } catch (e) {
    const error = e instanceof Error ? e.message : "캘린더를 읽지 못했어요.";
    if (c && c.url === url) return { meetings: c.meetings, source: "ics", error, fetchedAt: c.at };
    return { meetings: [], source: "ics", error };
  }
}

/** Google 비공개 iCal 주소만 받는다 (다른 서버로 요청을 보내지 않도록) */
export function validIcsUrl(u: string) {
  try {
    const url = new URL(u);
    return url.protocol === "https:" && url.hostname === "calendar.google.com" && /\/calendar\/ical\/.+\.ics$/.test(url.pathname);
  } catch {
    return false;
  }
}
