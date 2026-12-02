import { requireAdmin } from "@/lib/auth";
import { today } from "@/lib/dates";
import { lastImport, loadRecruiting } from "@/lib/recruiting-db";
import { PageShell } from "@/components/ui";
import { RecruitingDashboard } from "@/components/recruiting/RecruitingDashboard";
import { RecruitingUpload } from "@/components/recruiting/RecruitingUpload";

export default async function RecruitingPage() {
  await requireAdmin();
  const t = today();
  const [all, last] = await Promise.all([loadRecruiting({ includeClosed: true }), lastImport()]);
  const open = new Set(all.jobs.filter((j) => j.status === "open").map((j) => j.id));
  const jobs = all.jobs.filter((j) => open.has(j.id));
  const applicants = all.applicants.filter((a) => open.has(a.jobId));
  const stale = last && last.createdAt.slice(0, 10) < t;

  const header = (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <h1 className="text-[clamp(28px,3.4vw,40px)] font-bold leading-tight tracking-[-0.02em]">벙커키즈 채용 현황</h1>
      <div className="flex flex-wrap items-center gap-3">
        <div className="text-right text-[13px] leading-snug text-ink-500">
          {last ? (
            <>
              <div className="flex items-center justify-end gap-1.5">
                {stale && <span className="h-2 w-2 rounded-full bg-[#fbb315]" />}
                마지막 업로드 <b className="font-semibold tabular-nums text-ink-900">{last.createdAt}</b>
                {last.actorName && ` · ${last.actorName}`}
              </div>
              <div>{stale ? "오늘 파일이 아직 올라오지 않았어요." : last.fileName}</div>
            </>
          ) : (
            "아직 업로드한 파일이 없어요."
          )}
        </div>
        <RecruitingUpload prev={all} saved={last?.config ?? { columns: {}, stages: {} }} today={t} />
      </div>
    </div>
  );

  return (
    <PageShell>
      <RecruitingDashboard jobs={jobs} applicants={applicants} today={t} header={header} canEdit />
    </PageShell>
  );
}
