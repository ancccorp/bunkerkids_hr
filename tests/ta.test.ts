import { test } from "node:test";
import assert from "node:assert/strict";
import { channelOf, detailsOf, kstToday, parseCountsMessage, parseIcs, parseMeetingTitle, periodOf } from "../src/lib/ta";
import { planImport, type ImportRow } from "../src/lib/recruiting";

test("기간: 월간 1일~말일, 주간 월~일, 일간", () => {
  const m = periodOf("month", "2026-02-14");
  assert.deepEqual([m.start, m.end, m.prev, m.next], ["2026-02-01", "2026-02-28", "2026-01-31", "2026-03-01"]);
  const w = periodOf("week", "2026-12-02"); // 수요일
  assert.deepEqual([w.start, w.end], ["2026-11-30", "2026-12-06"]);
  assert.equal(periodOf("week", "2026-12-06").start, "2026-11-30"); // 일요일은 그 주 끝
  assert.equal(periodOf("week", "2026-12-07").start, "2026-12-07");
  const d = periodOf("day", "2026-12-02");
  assert.equal(d.label, "12월 2일 (수)");
  assert.equal(periodOf("month", "2026-12-31").next, "2027-01-01");
});

test("한국 날짜: UTC 15시 이후는 다음 날", () => {
  assert.equal(kstToday(new Date("2026-12-01T14:59:00Z")), "2026-12-01");
  assert.equal(kstToday(new Date("2026-12-01T15:00:00Z")), "2026-12-02");
});

test("캘린더 제목 해석", () => {
  assert.deepEqual(parseMeetingTitle("[커피챗] PD 장하영 - 링크드인"), {
    format: "커피챗", position: "PD", name: "장하영", note: "", channelText: "링크드인", channel: "linkedin",
  });
  const a = parseMeetingTitle("[미팅] 백요선 TA - 사내추천")!;
  assert.equal(a.name, "백요선");
  assert.equal(a.channel, "referral");
  const b = parseMeetingTitle("[커피챗] BE 김한동(스캐터랩)")!;
  assert.deepEqual([b.position, b.name, b.note, b.channel], ["BE", "김한동", "스캐터랩", "unknown"]);
  const c = parseMeetingTitle("[콜스크리닝] AI Researcher 박민경")!;
  assert.deepEqual([c.position, c.name], ["AI Researcher", "박민경"]);
  const d = parseMeetingTitle("[커피챗] PM 이시영 매치그룹")!;
  assert.deepEqual([d.position, d.name, d.note], ["PM", "이시영", "매치그룹"]);
  const e = parseMeetingTitle("[콜스크리닝] (JP)PM Kim Min - 원티드")!;
  assert.deepEqual([e.name, e.channel], ["Kim Min", "inbound"]);
  assert.equal(parseMeetingTitle("[콜스크리닝] FE 김하은 - 헤드헌터")!.channel, "headhunter");
  assert.equal(parseMeetingTitle("주간 회의"), null);
});

test("채널 분류", () => {
  assert.equal(channelOf("헤드헌터(히든스카우트)"), "headhunter");
  assert.equal(channelOf("지인"), "referral");
  assert.equal(channelOf("원티드"), "inbound");
  assert.equal(channelOf("Remember"), "remember");
  assert.equal(channelOf(""), "unknown");
});

test("Slack 답장 해석", () => {
  assert.deepEqual(parseCountsMessage("링크드인 12 리멤버 3 레퍼럴 1 헤드헌터 2"), { linkedin: 12, remember: 3, referral: 1, headhunter: 2 });
  assert.deepEqual(parseCountsMessage("링크드인: 7, 헤드헌터=0"), { linkedin: 7, headhunter: 0 });
  assert.deepEqual(parseCountsMessage("10 4 0 1"), { linkedin: 10, remember: 4, referral: 0, headhunter: 1 });
  assert.deepEqual(parseCountsMessage("오늘은 못 보냈어요"), {});
});

test("iCal 해석: 접힌 줄, 시간대, 취소 일정, 설명", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "DTSTART:20261006T063000Z",
    "SUMMARY:[콜스크리닝] FE 황성하 - 원티드",
    "UID:a1",
    'DESCRIPTION:지원자: <a href="https://app.ninehire.com/x/1" target="_blank">지원자 정',
    ' 보 보기</a><br>내부 메모: 처우 확인',
    "ATTENDEE;CN=x:mailto:x@example.com",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "DTSTART;TZID=Asia/Seoul:20261005T190000",
    "SUMMARY:[커피챗] BD 김현중 - 링크드인",
    "UID:a2",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "DTSTART:20261007T010000Z",
    "SUMMARY:[커피챗] PM 취소됨 - 링크드인",
    "STATUS:CANCELLED",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "DTSTART;VALUE=DATE:20261008",
    "SUMMARY:팀 회식",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const ms = parseIcs(ics);
  assert.equal(ms.length, 2);
  assert.deepEqual([ms[0].date, ms[0].time, ms[0].name], ["2026-10-05", "19:00", "김현중"]);
  assert.deepEqual([ms[1].date, ms[1].time, ms[1].attendees], ["2026-10-06", "15:30", 1]);
  assert.equal(ms[1].link, "https://app.ninehire.com/x/1");
  assert.equal(ms[1].memo, "처우 확인");
  assert.equal(detailsOf('<a href="http://evil.example/ninehire">지원자</a>').link, ""); // https 만
});

const row = (o: Partial<ImportRow>): ImportRow => ({ name: "김지원", job: "PM", step: "서류", status: "", source: "링크드인", applied: "2026-11-20", key: "k1", ...o });

test("업로드 이력: 첫 파일은 지원만, 이후 단계 이동은 건너뛴 단계까지 남긴다", () => {
  const first = planImport({ jobs: [], applicants: [] }, [row({ step: "1차 인터뷰" })], {}, true, "2026-11-25");
  assert.deepEqual(first.events.map((e) => [e.kind, e.stage, e.at]), [["applied", "applied", "2026-11-20"]]);
  const next = planImport(first, [row({ step: "처우협의" }), row({ name: "이서준", key: "k2", step: "2차 인터뷰", applied: "2026-12-01" })], {}, true, "2026-12-02");
  assert.deepEqual(
    next.events.map((e) => [e.applicantId === first.applicants[0].id ? "kim" : "lee", e.kind, e.stage, e.at]),
    [
      ["kim", "stage", "int2", "2026-12-02"],
      ["kim", "stage", "offer", "2026-12-02"],
      ["lee", "applied", "applied", "2026-12-01"],
      ["lee", "stage", "screen", "2026-12-02"],
      ["lee", "stage", "int1", "2026-12-02"],
      ["lee", "stage", "int2", "2026-12-02"],
    ],
  );
  const after = planImport(next, [row({ step: "처우협의", status: "불합격" }), row({ name: "이서준", key: "k2", step: "2차 인터뷰", applied: "2026-12-01" })], {}, true, "2026-12-03");
  assert.deepEqual(after.events.map((e) => [e.kind, e.stage]), [["rejected", "offer"]]);
});
