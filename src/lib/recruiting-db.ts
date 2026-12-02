import "server-only";
import { all, get, run } from "./db";
import type { ImportPlan, RecruitApplicant, RecruitJob, StageChoice } from "./recruiting";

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
  await run(
    `INSERT INTO recruit_imports (file_name, row_count, applicants, added, moved, removed, config, actor_id, actor_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    meta.fileName, meta.rowCount, plan.applicants.length, plan.added, plan.moved, plan.removed.length,
    JSON.stringify(meta.config), meta.actor.id, meta.actor.name, meta.stamp);
}

export async function setJobDetails(id: string, team: string, headcount: number) {
  await run("UPDATE recruit_jobs SET team = ?, headcount = ? WHERE id = ?", team, headcount, id);
}
