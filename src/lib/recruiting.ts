// 채용 현황: 나인하이어 지원자 엑셀을 공통 6단계 파이프라인으로 정리하는 순수 함수 모음.
// 서버(반영)와 브라우저(미리보기)가 같은 계산을 쓰도록 server-only 를 붙이지 않는다.

export const STAGES = [
  { key: "applied", name: "지원접수", short: "지원" },
  { key: "screen", name: "서류검토", short: "서류" },
  { key: "int1", name: "1차 면접", short: "1차" },
  { key: "int2", name: "2차 면접", short: "2차" },
  { key: "offer", name: "처우협의", short: "처우" },
  { key: "hired", name: "입사확정", short: "입사" },
] as const;

export type Stage = (typeof STAGES)[number]["key"];
export type AppStatus = "active" | "rejected" | "withdrawn" | "hired";
/** 단계 매칭 선택지: 공통 단계 + 불합격(단계 유지) + 집계 제외 */
export type StageChoice = Stage | "rejected" | "skip";

export const STAGE_INDEX: Record<string, number> = Object.fromEntries(STAGES.map((s, i) => [s.key, i]));
export const STAGE_CHOICES: [StageChoice, string][] = [
  ...STAGES.map((s) => [s.key, s.name] as [StageChoice, string]),
  ["rejected", "불합격 (단계는 유지)"],
  ["skip", "집계에서 제외"],
];
/** 같은 단계에 이 일수 이상 머물면 '정체' */
export const STUCK_DAYS = 7;

export type RecruitJob = {
  id: string;
  title: string;
  team: string;
  headcount: number;
  sortOrder: number;
  status: "open" | "closed";
  openedAt: string;
};

export type RecruitApplicant = {
  id: string;
  jobId: string;
  name: string;
  stage: Stage;
  stepLabel: string;
  status: AppStatus;
  source: string;
  appliedAt: string;
  stageSince: string;
};

/** 기간 보고서용 이력. applied: 지원(지원일), stage: 단계 진입(업로드한 날), rejected/withdrawn: 불합격·포기(업로드한 날) */
export type RecruitEvent = {
  applicantId: string;
  jobId: string;
  source: string;
  kind: "applied" | "stage" | "rejected" | "withdrawn";
  stage: Stage;
  at: string;
};

/** 엑셀 한 행을 정리한 것. key 는 이메일·연락처를 브라우저에서 해시한 값(원문은 서버로 보내지 않는다). */
export type ImportRow = { name: string; job: string; step: string; status: string; source: string; applied: string; key: string };

// ── 열 이름 추정 ──────────────────────────────────────

export const FIELDS = [
  { key: "name", label: "이름", required: true },
  { key: "job", label: "공고", required: true },
  { key: "step", label: "전형 단계", required: true },
  { key: "status", label: "상태", required: false },
  { key: "source", label: "지원 경로", required: false },
  { key: "applied", label: "지원일", required: false },
  { key: "key", label: "동일인 구분 (이메일·연락처)", required: false },
] as const;
export type FieldKey = (typeof FIELDS)[number]["key"];

const ALIASES: Record<FieldKey, string[]> = {
  name: ["이름", "지원자명", "성명", "지원자", "지원자이름"],
  job: ["공고", "공고명", "채용공고", "채용공고명", "포지션", "지원공고", "지원포지션"],
  step: ["전형", "전형단계", "단계", "현재단계", "진행단계", "채용단계", "현재전형"],
  status: ["상태", "진행상태", "결과", "합격여부", "합불", "평가결과", "지원상태"],
  source: ["지원경로", "유입경로", "채널", "경로", "지원채널", "유입채널"],
  applied: ["지원일", "지원일시", "지원날짜", "접수일", "접수일시", "등록일", "지원한날짜"],
  key: ["이메일", "email", "e-mail", "연락처", "휴대폰", "휴대폰번호", "전화번호", "핸드폰"],
};

export const norm = (v: unknown) => String(v ?? "").replace(/\s+/g, "").toLowerCase();

export function guessColumn(headers: string[], field: FieldKey) {
  const a = ALIASES[field];
  let i = headers.findIndex((h) => a.includes(norm(h)));
  if (i < 0) i = headers.findIndex((h) => a.some((x) => x.length > 1 && norm(h).includes(x)));
  return i;
}

/** 앞쪽 10행 안에서 열 제목 행을 찾는다 (가장 많은 항목이 맞는 행, 최소 2개). */
export function findHeaderRow(rows: unknown[][]) {
  let best: { index: number; score: number } | null = null;
  for (let r = 0; r < Math.min(10, rows.length); r++) {
    const h = rows[r].map((v) => String(v ?? "").trim());
    const score = FIELDS.filter((f) => guessColumn(h, f.key) >= 0).length;
    if (score >= 2 && (!best || score > best.score)) best = { index: r, score };
  }
  return best;
}

// ── 단계·상태 추정 ─────────────────────────────────────

export function guessStage(label: string): StageChoice {
  const t = norm(label);
  if (/불합격|탈락|드랍|drop|불통과|reject|포기|취소|철회|withdraw/.test(t)) return "rejected";
  if (/입사|최종합격|hired|^합격$/.test(t)) return "hired";
  if (/처우|오퍼|offer|연봉|레퍼런스/.test(t)) return "offer";
  if (/2차|최종면접|최종인터뷰|임원|대표|컬처|culture/.test(t)) return "int2";
  if (/1차|면접|인터뷰|과제|코딩|기술|실무|전화|interview/.test(t)) return "int1";
  if (/검토|평가|포트폴리오|sora|스크리닝/.test(t)) return "screen";
  return "applied";
}

export function statusKind(v: string): AppStatus | null {
  const t = norm(v);
  if (!t) return null;
  if (/불합격|탈락|불통과|reject/.test(t)) return "rejected";
  if (/포기|취소|철회|withdraw/.test(t)) return "withdrawn";
  if (/입사|최종합격|hired/.test(t)) return "hired";
  return null;
}

/** 엑셀 날짜(일련번호, Date, 'YYYY.MM.DD …' 문자열) → 'YYYY-MM-DD' */
export function toYMD(v: unknown): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  if (v instanceof Date && !isNaN(v.getTime())) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = String(v ?? "");
  if (/^\d{5}(\.\d+)?$/.test(s.trim())) return toYMD(Number(s));
  const m = /(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/.exec(s);
  return m ? `${m[1]}-${pad(+m[2])}-${pad(+m[3])}` : "";
}

/** 짧은 안정 해시 (FNV-1a). 문서 id 와 동일인 키에 쓴다. 보안용이 아니다. */
export function shortHash(text: string) {
  let h = 2166136261;
  for (const c of text) {
    h ^= c.codePointAt(0)!;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(36);
}

export const jobIdOf = (title: string) => "j" + shortHash(norm(title));
export const applicantIdOf = (row: Pick<ImportRow, "job" | "name" | "applied" | "key">) =>
  "a" + shortHash(norm(row.job) + "|" + (row.key ? row.key : norm(row.name) + "|" + row.applied));

// ── 업로드 반영 계획 ───────────────────────────────────

export type ImportPlan = {
  jobs: RecruitJob[]; // 새로 쓰거나 갱신할 공고
  applicants: RecruitApplicant[]; // 파일에 있는 지원자 (정리된 값)
  changed: RecruitApplicant[]; // 그중 실제로 바뀐 것
  removed: string[]; // 지울 지원자 id
  closing: string[]; // 마감 처리할 공고 id
  labels: [string, number][]; // 파일 속 단계 이름과 인원 (많은 순)
  usedStages: Record<string, StageChoice>;
  events: RecruitEvent[];
  added: number;
  moved: number;
};

export function planImport(
  prev: { jobs: RecruitJob[]; applicants: RecruitApplicant[] },
  rows: ImportRow[],
  stageMap: Record<string, StageChoice>,
  full: boolean,
  today: string,
): ImportPlan {
  const prevA = new Map(prev.applicants.map((a) => [a.id, a]));
  const prevJ = new Map(prev.jobs.map((j) => [j.id, j]));
  const apps = new Map<string, RecruitApplicant>();
  const jobs = new Map<string, { title: string; first: string }>();
  const labels = new Map<string, number>();
  const pending: { old?: RecruitApplicant; now: RecruitApplicant }[] = [];
  const used: Record<string, StageChoice> = {};
  // 처음 올리는 파일은 기준점: 지원 외 단계 이력은 언제 일어났는지 모르므로 남기지 않는다
  const baseline = prev.applicants.length === 0;

  for (const r of rows) {
    const name = r.name.trim();
    const title = r.job.trim();
    if (!name || !title) continue;
    const label = r.step.trim() || "(단계 없음)";
    labels.set(label, (labels.get(label) ?? 0) + 1);
    const choice = stageMap[label] ?? guessStage(label);
    used[label] = choice;
    if (choice === "skip") continue;

    const applied = toYMD(r.applied);
    const id = applicantIdOf({ ...r, job: title, name, applied });
    const old = prevA.get(id);
    let stage: Stage;
    let status: AppStatus = "active";
    if (choice === "rejected") {
      status = "rejected";
      stage = old?.stage ?? "applied";
    } else stage = choice;
    const sk = statusKind(r.status);
    if (sk === "rejected" || sk === "withdrawn") status = sk;
    if (sk === "hired" || stage === "hired") {
      status = "hired";
      stage = "hired";
    }
    // 단계에 들어온 날: 같은 단계면 유지, 바뀌었으면 오늘, 처음 보는 지원자는 지원접수면 지원일
    const stageSince = old && old.stage === stage ? old.stageSince || today : old ? today : stage === "applied" && applied ? applied : today;

    const jobId = jobIdOf(title);
    apps.set(id, { id, jobId, name, stage, stepLabel: label, status, source: r.source.trim(), appliedAt: applied, stageSince });
    if (!old || old.stage !== stage || old.status !== status || old.jobId !== jobId) pending.push({ old, now: apps.get(id)! });
    const j = jobs.get(jobId) ?? { title, first: applied || today };
    if (applied && applied < j.first) j.first = applied;
    jobs.set(jobId, j);
  }

  const same = (a: RecruitApplicant, b?: RecruitApplicant) =>
    !!b && (Object.keys(a) as (keyof RecruitApplicant)[]).every((k) => (a[k] ?? "") === (b[k] ?? ""));
  const list = [...apps.values()];
  let order = Math.max(-1, ...prev.jobs.map((j) => j.sortOrder));
  const jobList: RecruitJob[] = [...jobs].map(([id, j]) => {
    const p = prevJ.get(id);
    return {
      id,
      title: j.title,
      team: p?.team ?? "",
      headcount: p?.headcount ?? 0,
      sortOrder: p?.sortOrder ?? ++order,
      status: "open",
      openedAt: p?.openedAt && p.openedAt < j.first ? p.openedAt : j.first,
    };
  });

  const events: RecruitEvent[] = [];
  for (const { old, now } of pending) {
    if (apps.get(now.id) !== now) continue; // 파일 안 중복 행은 마지막 것만
    const ev = (kind: RecruitEvent["kind"], stage: Stage, at: string) =>
      events.push({ applicantId: now.id, jobId: now.jobId, source: now.source, kind, stage, at });
    if (!old) ev("applied", "applied", now.appliedAt || today);
    const from = old ? STAGE_INDEX[old.stage] : 0;
    const to = STAGE_INDEX[now.stage];
    if (!(baseline && !old)) for (let i = from + 1; i <= to; i++) ev("stage", STAGES[i].key, today);
    if ((now.status === "rejected" || now.status === "withdrawn") && old?.status !== now.status && !(baseline && !old)) ev(now.status, now.stage, today);
  }

  return {
    jobs: jobList,
    applicants: list,
    changed: list.filter((a) => !same(a, prevA.get(a.id))),
    removed: full ? prev.applicants.filter((a) => !apps.has(a.id)).map((a) => a.id) : [],
    closing: full ? prev.jobs.filter((j) => !jobs.has(j.id) && j.status !== "closed").map((j) => j.id) : [],
    labels: [...labels].sort((a, b) => b[1] - a[1]),
    usedStages: used,
    events,
    added: list.filter((a) => !prevA.has(a.id)).length,
    moved: list.filter((a) => {
      const o = prevA.get(a.id);
      return o && (o.stage !== a.stage || o.status !== a.status);
    }).length,
  };
}

// ── 체험판 예시 데이터 ─────────────────────────────────

/** 체험판(데모)용 가상 공고·지원자. 이름은 무작위 조합이다. */
export function sampleRecruiting(today: string): { jobs: RecruitJob[]; applicants: RecruitApplicant[]; events: RecruitEvent[] } {
  let seed = 20261130;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
  const base = new Date(today + "T00:00:00");
  const day = (offset: number) => {
    const d = new Date(base);
    d.setDate(d.getDate() + offset);
    return toYMD(d);
  };
  const defs = [
    { title: "프로덕트 매니저", team: "프로덕트", open: 62, hc: 1, n: 54, steps: ["서류", "서류검토(sora)", "1차 인터뷰", "2차 인터뷰", "처우협의", "입사확정"] },
    { title: "프론트엔드 개발자", team: "개발", open: 48, hc: 2, n: 71, steps: ["지원", "서류 평가", "과제 리뷰", "컬처핏 면접", "오퍼", "합격"] },
    { title: "백엔드 개발자", team: "개발", open: 35, hc: 1, n: 38, steps: ["지원", "서류 평가", "기술 면접", "임원 면접", "오퍼", "합격"] },
    { title: "콘텐츠 디자이너", team: "디자인", open: 40, hc: 1, n: 46, steps: ["서류", "포트폴리오 검토", "실무 면접", "대표 면접", "처우협의", "입사확정"] },
    { title: "퍼포먼스 마케터", team: "마케팅", open: 21, hc: 1, n: 33, steps: ["서류", "서류 검토", "1차 면접", "2차 면접", "처우협의", "입사확정"] },
    { title: "고객경험(CX) 매니저", team: "운영", open: 14, hc: 2, n: 27, steps: ["서류", "전화 인터뷰", "1차 면접", "최종 면접", "처우협의", "입사확정"] },
  ];
  const pass = [0.58, 0.45, 0.55, 0.6, 0.8];
  const sur = "김이박최정강조윤장임한오서신권황안송류홍".split("");
  const giv = "민서지현우준윤아하은도영수진태성예린건호소율시".split("");
  const srcs: [string, number][] = [["원티드", 0.26], ["잡코리아", 0.16], ["사람인", 0.12], ["링크드인", 0.12], ["홈페이지", 0.1], ["리멤버", 0.08], ["지인추천", 0.08], ["헤드헌터", 0.08]];
  const src = () => {
    let x = rnd();
    for (const [n, p] of srcs) if ((x -= p) < 0) return n;
    return "원티드";
  };
  const jobs: RecruitJob[] = [];
  const applicants: RecruitApplicant[] = [];
  defs.forEach((j, order) => {
    const jobId = jobIdOf(j.title);
    jobs.push({ id: jobId, title: j.title, team: j.team, headcount: j.hc, sortOrder: order, status: "open", openedAt: day(-j.open) });
    let hired = 0;
    for (let i = 0; i < j.n; i++) {
      const age = Math.floor(Math.pow(rnd(), 0.8) * j.open);
      const reach = Math.min(5, Math.floor(age / 4));
      let k = 0;
      while (k < reach && rnd() < pass[k]) k++;
      if (k === 5 && hired >= j.hc) k = 4;
      let status: AppStatus = "active";
      if (k === 5) {
        status = "hired";
        hired++;
      } else if (k < reach) status = rnd() < 0.12 ? "active" : "rejected";
      const stalled = status === "active" && k < reach;
      const inStage = Math.round(stalled ? Math.min(age - k * 3, 7 + rnd() * 12) : rnd() * Math.max(0, Math.min(age - k * 3, 6)));
      const name = pick(sur) + pick(giv) + pick(giv);
      const appliedAt = day(-age);
      applicants.push({
        id: applicantIdOf({ job: j.title, name, applied: appliedAt, key: `demo${order}-${i}` }),
        jobId, name, stage: STAGES[k].key, stepLabel: j.steps[k], status, source: src(), appliedAt, stageSince: day(-Math.max(0, inStage)),
      });
    }
  });
  return { jobs, applicants, events: sampleEvents(applicants) };
}

/** 예시 지원자의 단계 이동 이력을 지원일과 현재 단계 진입일 사이에 고르게 펼친다 */
function sampleEvents(apps: RecruitApplicant[]): RecruitEvent[] {
  const out: RecruitEvent[] = [];
  const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  const plus = (a: string, n: number) => toYMD(new Date(Date.parse(a + "T00:00:00") + n * 86400000));
  for (const a of apps) {
    const base = { applicantId: a.id, jobId: a.jobId, source: a.source };
    out.push({ ...base, kind: "applied", stage: "applied", at: a.appliedAt });
    const k = STAGE_INDEX[a.stage];
    const span = Math.max(0, days(a.appliedAt, a.stageSince));
    for (let i = 1; i <= k; i++) out.push({ ...base, kind: "stage", stage: STAGES[i].key, at: i === k ? a.stageSince : plus(a.appliedAt, Math.round((span * i) / k)) });
    if (a.status === "rejected" || a.status === "withdrawn") out.push({ ...base, kind: a.status, stage: a.stage, at: a.stageSince });
  }
  return out;
}
