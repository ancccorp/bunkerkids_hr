import "server-only";
import { all, get, run } from "./db";
import type { ImportPlan, RecruitApplicant, RecruitEvent, RecruitJob, StageChoice } from "./recruiting";
import type { Channel } from "./ta";

type JobRow = { id: string; title: string; team: string; headcount: number; sort_order: number; status: string; opened_at: string };
type AppRow = {
  id: string; job_id: string; name: string; stage: string; step_label: string; status: string;
  source: string; applied_at: string; stage_since: string;
};

export type ImportConfig = { columns: Record<string, string>; stages: Record<string, StageChoice> };
export type LastImport = { fileName: string; createdAt: string; actorName: string; applicants: number; added: number; moved: number; removed: number };

export async function loadRecruiting(opts: { includeClosed?: boolean } = {}) {
  const jobs = (await all<JobRow>("SELECT * FROM recruit_jobs ORDER BY sort_order, title")).map(
    (j): RecruitJob => ({ id: j.id, title: j.title, team: j.team, headcount: Number(j.headcount), sortOrder: Number(j.sort_order), status: j.status === "closed" ? "closed" : "open", openedAt: j.opened_at }),
  );
  const applicants = (await all<AppRow>("SELECT * FROM recruit_applicants")).map(
    (a): RecruitApplicant => ({
      id: a.id, jobId: a.job_id, name: a.name, stage: a.stage as RecruitApplicant["stage"], stepLabel: a.step_label,
      status: a.status as RecruitApplicant["status"], source: a.source, appliedAt: a.applied_at, stageSince: a.stage_since,
    }),
  );
  if (opts.includeClosed) return { jobs, applicants };
  const open = new Set(jobs.filter((j) => j.status === "open").map((j) => j.id));
  return { jobs: jobs.filter((j) => open.has(j.id)), applicants: applicants.filter((a) => open.has(a.jobId)) };
}

export async function lastImport(): Promise<(LastImport & { config: ImportConfig }) | null> {
  const r = await get<{ file_name: string; created_at: string; actor_name: string | null; applicants: number; added: number; moved: number; removed: number; config: string }>(
    "SELECT * FROM recruit_imports ORDER BY id DESC LIMIT 1");
  if (!r) return null;
  let config: ImportConfig = { columns: {}, stages: {} };
  try {
    config = { columns: {}, stages: {}, ...JSON.parse(r.config) };
  } catch {}
  return {
    fileName: r.file_name, createdAt: r.created_at, actorName: r.actor_name ?? "", config,
    applicants: Number(r.applicants), added: Number(r.added), moved: Number(r.moved), removed: Number(r.removed),
  };
}

export async function saveJobs(jobs: RecruitJob[]) {
  for (const j of jobs) {
    await run(
      `INSERT INTO recruit_jobs (id, title, team, headcount, sort_order, status, opened_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, status = EXCLUDED.status, opened_at = EXCLUDED.opened_at`,
      j.id, j.title, j.team, j.headcount, j.sortOrder, j.status, j.openedAt);
  }
}

export async function saveApplicants(apps: RecruitApplicant[], stamp: string) {
  for (const a of apps) {
    await run(
      `INSERT INTO recruit_applicants (id, job_id, name, stage, step_label, status, source, applied_at, stage_since, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET job_id = EXCLUDED.job_id, name = EXCLUDED.name, stage = EXCLUDED.stage, step_label = EXCLUDED.step_label,
         status = EXCLUDED.status, source = EXCLUDED.source, applied_at = EXCLUDED.applied_at, stage_since = EXCLUDED.stage_since, updated_at = EXCLUDED.updated_at`,
      a.id, a.jobId, a.name, a.stage, a.stepLabel, a.status, a.source, a.appliedAt, a.stageSince, stamp);
  }
}

/** 반드시 트랜잭션 안에서 호출한다. */
export async function applyImport(
  plan: ImportPlan,
  meta: { fileName: string; rowCount: number; config: ImportConfig; actor: { id: number; name: string }; stamp: string },
) {
  await saveJobs(plan.jobs);
  await saveApplicants(plan.changed, meta.stamp);
  for (const id of plan.removed) await run("DELETE FROM recruit_applicants WHERE id = ?", id);
  for (const id of plan.closing) await run("UPDATE recruit_jobs SET status = 'closed' WHERE id = ?", id);
  const importId = await run(
    `INSERT INTO recruit_imports (file_name, row_count, applicants, added, moved, removed, config, actor_id, actor_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    meta.fileName, meta.rowCount, plan.applicants.length, plan.added, plan.moved, plan.removed.length,
    JSON.stringify(meta.config), meta.actor.id, meta.actor.name, meta.stamp);
  await saveEvents(plan.events, importId);
}

export async function saveEvents(events: RecruitEvent[], importId: number | null) {
  for (const e of events) {
    await run("INSERT INTO recruit_events (applicant_id, job_id, source, kind, stage, at, import_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
      e.applicantId, e.jobId, e.source, e.kind, e.stage, e.at, importId);
  }
}

export type EventRow = RecruitEvent & { importId: number | null };
export async function eventsBetween(start: string, end: string): Promise<EventRow[]> {
  const rows = await all<{ applicant_id: string; job_id: string; source: string; kind: string; stage: string; at: string; import_id: number | null }>(
    "SELECT applicant_id, job_id, source, kind, stage, at, import_id FROM recruit_events WHERE at >= ? AND at <= ?", start, end);
  return rows.map((r) => ({
    applicantId: r.applicant_id, jobId: r.job_id, source: r.source, kind: r.kind as RecruitEvent["kind"],
    stage: r.stage as RecruitEvent["stage"], at: r.at, importId: r.import_id == null ? null : Number(r.import_id),
  }));
}

export type ImportRowInfo = LastImport & { id: number; rowCount: number };
export async function importsBetween(start: string, end: string): Promise<ImportRowInfo[]> {
  const rows = await all<{ id: number; file_name: string; created_at: string; actor_name: string | null; row_count: number; applicants: number; added: number; moved: number; removed: number }>(
    "SELECT id, file_name, created_at, actor_name, row_count, applicants, added, moved, removed FROM recruit_imports WHERE substr(created_at, 1, 10) >= ? AND substr(created_at, 1, 10) <= ? ORDER BY id DESC",
    start, end);
  return rows.map((r) => ({
    id: Number(r.id), fileName: r.file_name, createdAt: r.created_at, actorName: r.actor_name ?? "", rowCount: Number(r.row_count),
    applicants: Number(r.applicants), added: Number(r.added), moved: Number(r.moved), removed: Number(r.removed),
  }));
}

// ── 아웃바운드 발송 수 ─────────────────────────────────

export async function outboundBetween(start: string, end: string) {
  const rows = await all<{ date: string; channel: string; count: number; updated_by: string | null; updated_at: string }>(
    "SELECT * FROM outbound_counts WHERE date >= ? AND date <= ? ORDER BY date", start, end);
  return rows.map((r) => ({ date: r.date, channel: r.channel as Channel, count: Number(r.count), updatedBy: r.updated_by ?? "", updatedAt: r.updated_at }));
}

export async function setOutboundCount(date: string, channel: Channel, count: number, by: string, stamp: string) {
  await run(
    `INSERT INTO outbound_counts (date, channel, count, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (date, channel) DO UPDATE SET count = EXCLUDED.count, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
    date, channel, count, by, stamp);
}

export async function deleteOutboundCount(date: string, channel: Channel) {
  await run("DELETE FROM outbound_counts WHERE date = ? AND channel = ?", date, channel);
}

// ── TA 설정 (settings 테이블의 ta_ 키) ──────────────────

export async function taSetting(key: "ta_calendar_ics") {
  return (await get<{ value: string }>("SELECT value FROM settings WHERE key = ?", key))?.value ?? "";
}
export async function setTaSetting(key: "ta_calendar_ics", value: string) {
  await run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", key, value);
}

// ── Slack 알림 ────────────────────────────────────────

export async function saveSlackPrompt(ts: string, channel: string, date: string, stamp: string) {
  await run("INSERT INTO slack_prompts (ts, channel, date, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (ts) DO NOTHING", ts, channel, date, stamp);
}
export async function slackPrompt(ts: string) {
  return get<{ ts: string; channel: string; date: string }>("SELECT ts, channel, date FROM slack_prompts WHERE ts = ?", ts);
}

export async function setJobDetails(id: string, team: string, headcount: number) {
  await run("UPDATE recruit_jobs SET team = ?, headcount = ? WHERE id = ?", team, headcount, id);
}
