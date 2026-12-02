import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applicantIdOf,
  findHeaderRow,
  guessColumn,
  guessStage,
  planImport,
  sampleRecruiting,
  statusKind,
  toYMD,
  type ImportRow,
} from "../src/lib/recruiting";
import { parseCsv } from "../src/lib/xlsx-lite";

const row = (o: Partial<ImportRow>): ImportRow => ({ name: "김지원", job: "프로덕트 매니저", step: "서류", status: "", source: "원티드", applied: "2026-11-20", key: "k1", ...o });

test("나인하이어 단계 이름을 공통 단계로 추정", () => {
  assert.equal(guessStage("서류"), "applied");
  assert.equal(guessStage("서류검토(sora)"), "screen");
  assert.equal(guessStage("포트폴리오 검토"), "screen");
  assert.equal(guessStage("1차 인터뷰"), "int1");
  assert.equal(guessStage("과제 리뷰"), "int1");
  assert.equal(guessStage("최종 면접"), "int2");
  assert.equal(guessStage("임원 면접"), "int2");
  assert.equal(guessStage("처우협의"), "offer");
  assert.equal(guessStage("합격"), "hired");
  assert.equal(guessStage("서류 불합격"), "rejected");
  assert.equal(statusKind("불합격"), "rejected");
  assert.equal(statusKind("지원 취소"), "withdrawn");
  assert.equal(statusKind("진행중"), null);
});

test("열 제목 행 찾기와 열 추정", () => {
  const rows = [["지원자 목록 (2026.12.02)"], [], ["No", "지원자명", "채용 공고", "현재 단계", "지원 경로", "지원일시", "이메일"], ["1", "김지원"]];
  const h = findHeaderRow(rows);
  assert.equal(h?.index, 2);
  const heads = rows[2] as string[];
  assert.equal(guessColumn(heads, "name"), 1);
  assert.equal(guessColumn(heads, "job"), 2);
  assert.equal(guessColumn(heads, "step"), 3);
  assert.equal(guessColumn(heads, "source"), 4);
  assert.equal(guessColumn(heads, "applied"), 5);
  assert.equal(guessColumn(heads, "key"), 6);
  assert.equal(guessColumn(heads, "status"), -1);
});

test("날짜 형식 정리", () => {
  assert.equal(toYMD("2026.11.28 14:03"), "2026-11-28");
  assert.equal(toYMD("2026-1-5"), "2026-01-05");
  assert.equal(toYMD("2026년 3월 9일"), "2026-03-09");
  assert.equal(toYMD(46354), "2026-11-28"); // 엑셀 일련번호
  assert.equal(toYMD(""), "");
});

test("첫 업로드: 공고·지원자 생성, 지원접수는 지원일부터 머문 것으로", () => {
  const p = planImport({ jobs: [], applicants: [] }, [row({}), row({ name: "이서준", key: "k2", step: "1차 인터뷰" })], {}, true, "2026-12-02");
  assert.equal(p.jobs.length, 1);
  assert.equal(p.added, 2);
  const a = p.applicants.find((x) => x.name === "김지원")!;
  assert.equal(a.stage, "applied");
  assert.equal(a.stageSince, "2026-11-20");
  assert.equal(p.applicants.find((x) => x.name === "이서준")!.stageSince, "2026-12-02");
});

test("다음 업로드: 같은 단계면 들어온 날 유지, 바뀌면 오늘로", () => {
  const first = planImport({ jobs: [], applicants: [] }, [row({ step: "1차 인터뷰" }), row({ name: "이서준", key: "k2" })], {}, true, "2026-11-25");
  const prev = { jobs: first.jobs, applicants: first.applicants };
  const next = planImport(prev, [row({ step: "1차 인터뷰" }), row({ name: "이서준", key: "k2", step: "서류검토(sora)" })], {}, true, "2026-12-02");
  const kim = next.applicants.find((x) => x.name === "김지원")!;
  const lee = next.applicants.find((x) => x.name === "이서준")!;
  assert.equal(kim.stageSince, "2026-11-25");
  assert.equal(lee.stage, "screen");
  assert.equal(lee.stageSince, "2026-12-02");
  assert.equal(next.moved, 1);
  assert.equal(next.changed.length, 1); // 바뀐 사람만 저장
});

test("불합격은 직전 단계를 유지하고, 파일에 없는 지원자는 전체 목록일 때만 삭제", () => {
  const first = planImport({ jobs: [], applicants: [] }, [row({ step: "2차 인터뷰" }), row({ name: "이서준", key: "k2" })], {}, true, "2026-11-25");
  const prev = { jobs: first.jobs, applicants: first.applicants };
  const next = planImport(prev, [row({ step: "2차 인터뷰", status: "불합격" })], {}, true, "2026-12-02");
  assert.equal(next.applicants[0].stage, "int2");
  assert.equal(next.applicants[0].status, "rejected");
  assert.deepEqual(next.removed, [applicantIdOf({ job: "프로덕트 매니저", name: "이서준", applied: "2026-11-20", key: "k2" })]);
  assert.equal(planImport(prev, [row({ step: "2차 인터뷰" })], {}, false, "2026-12-02").removed.length, 0);
});

test("단계 매칭 직접 지정, 제외, 공고 마감 처리", () => {
  const first = planImport({ jobs: [], applicants: [] }, [row({}), row({ job: "백엔드 개발자", key: "k3" })], {}, true, "2026-11-25");
  const p = planImport(first, [row({ step: "커피챗" }), row({ name: "박도윤", key: "k4", step: "인재풀" })], { 커피챗: "int1", 인재풀: "skip" }, true, "2026-12-02");
  assert.equal(p.applicants.length, 1);
  assert.equal(p.applicants[0].stage, "int1");
  assert.equal(p.closing.length, 1);
});

test("CSV 읽기: 따옴표, 줄바꿈, 빈 줄", () => {
  assert.deepEqual(parseCsv('이름,공고\r\n"김, 지원","PM ""리드"""\n\n이서준,백엔드\n'), [["이름", "공고"], ["김, 지원", 'PM "리드"'], ["이서준", "백엔드"]]);
});

test("체험판 예시 데이터: 공고별 입사는 목표 인원 이하", () => {
  const s = sampleRecruiting("2026-12-02");
  assert.equal(s.jobs.length, 6);
  for (const j of s.jobs) assert.ok(s.applicants.filter((a) => a.jobId === j.id && a.status === "hired").length <= j.headcount);
  assert.equal(new Set(s.applicants.map((a) => a.id)).size, s.applicants.length);
});
