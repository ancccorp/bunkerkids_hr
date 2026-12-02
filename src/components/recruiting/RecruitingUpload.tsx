"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, Upload, X } from "lucide-react";
import {
  FIELDS,
  findHeaderRow,
  guessColumn,
  guessStage,
  norm,
  planImport,
  shortHash,
  STAGE_CHOICES,
  toYMD,
  type FieldKey,
  type ImportRow,
  type RecruitApplicant,
  type RecruitJob,
  type StageChoice,
} from "@/lib/recruiting";
import { readSpreadsheet } from "@/lib/xlsx-lite";
import { importRecruiting, type RecruitImportResult } from "@/app/actions";

type Parsed = {
  file: string;
  sheet: string;
  heads: string[];
  rows: (string | number)[][];
  cols: Record<FieldKey, number>;
  stageMap: Record<string, StageChoice>;
  full: boolean;
};

export function RecruitingUpload({
  prev,
  saved,
  today,
}: {
  prev: { jobs: RecruitJob[]; applicants: RecruitApplicant[] };
  saved: { columns: Record<string, string>; stages: Record<string, StageChoice> };
  today: string;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<Parsed | null>(null);
  const [result, setResult] = useState<RecruitImportResult | null>(null);
  const [pending, start] = useTransition();

  const close = () => {
    if (pending) return;
    setOpen(false);
    setData(null);
    setError("");
    setResult(null);
  };

  async function onFile(f: File) {
    setOpen(true);
    setBusy(true);
    setError("");
    setResult(null);
    setData(null);
    try {
      const sheets = await readSpreadsheet(f);
      let best: { sheet: string; index: number; score: number; rows: (string | number)[][] } | null = null;
      for (const s of sheets) {
        const h = findHeaderRow(s.rows);
        if (h && (!best || h.score > best.score)) best = { sheet: s.name, index: h.index, score: h.score, rows: s.rows };
      }
      if (!best) throw new Error("이름·공고·전형 단계 같은 열 제목을 찾지 못했어요. 나인하이어 지원자 목록 엑셀이 맞는지 확인해 주세요.");
      const heads = best.rows[best.index].map((v) => String(v ?? "").trim());
      const cols = {} as Record<FieldKey, number>;
      for (const fd of FIELDS) {
        const i = saved.columns[fd.key] ? heads.indexOf(saved.columns[fd.key]) : -1;
        cols[fd.key] = i >= 0 ? i : guessColumn(heads, fd.key);
      }
      const rows = best.rows.slice(best.index + 1).filter((r) => r.some((c) => String(c ?? "").trim()));
      setData({ file: f.name, sheet: best.sheet, heads, rows, cols, stageMap: { ...saved.stages }, full: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "파일을 읽지 못했어요.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const importRows: ImportRow[] = useMemo(() => {
    if (!data) return [];
    const cell = (r: (string | number)[], k: FieldKey) => (data.cols[k] >= 0 ? r[data.cols[k]] ?? "" : "");
    return data.rows.map((r) => {
      const key = String(cell(r, "key")).trim();
      return {
        name: String(cell(r, "name")).trim(),
        job: String(cell(r, "job")).trim(),
        step: String(cell(r, "step")).trim(),
        status: String(cell(r, "status")).trim(),
        source: String(cell(r, "source")).trim(),
        applied: toYMD(cell(r, "applied")),
        key: key ? "k" + shortHash(norm(key)) : "", // 이메일·연락처 원문은 서버로 보내지 않는다
      };
    });
  }, [data]);

  const plan = useMemo(
    () => (data ? planImport(prev, importRows, data.stageMap, data.full, today) : null),
    [data, importRows, prev, today],
  );
  const missing = data ? FIELDS.filter((f) => f.required && data.cols[f.key] < 0).map((f) => f.label) : [];

  function commit() {
    if (!data || !plan) return;
    start(async () => {
      try {
        const res = await importRecruiting({
          fileName: data.file,
          rowCount: data.rows.length,
          rows: importRows.filter((r) => r.name && r.job),
          stageMap: { ...data.stageMap, ...plan.usedStages },
          columns: Object.fromEntries(FIELDS.map((f) => [f.key, data.cols[f.key] >= 0 ? data.heads[data.cols[f.key]] : ""])),
          full: data.full,
        });
        setResult(res);
        if (res.ok) {
          setData(null);
          router.refresh();
        }
      } catch {
        setResult({ ok: false, error: "반영하지 못했어요. 잠시 뒤 다시 시도해 주세요." });
      }
    });
  }

  return (
    <>
      <button type="button" className="btn-primary" onClick={() => input.current?.click()}>
        <Upload size={16} /> 엑셀 업로드
      </button>
      <input
        ref={input}
        type="file"
        accept=".xlsx,.csv"
        className="hidden"
        onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
      />

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-0 sm:items-center sm:p-4" onClick={close}>
          <div
            role="dialog"
            aria-label="나인하이어 엑셀 업로드"
            className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-1 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">업로드 미리보기</h2>
                {data && (
                  <p className="mt-0.5 flex items-center gap-1.5 text-sm text-ink-500">
                    <FileSpreadsheet size={14} /> {data.file} · 시트 &apos;{data.sheet}&apos; · {data.rows.length}행
                  </p>
                )}
              </div>
              <button type="button" className="btn-ghost h-8 w-8 p-0" onClick={close} aria-label="닫기" disabled={pending}>
                <X size={18} />
              </button>
            </div>

            {busy && <p className="py-8 text-center text-sm text-ink-500">파일을 읽는 중…</p>}
            {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}

            {result?.ok && (
              <div className="mt-4 rounded-lg bg-brand-50 px-3 py-3 text-sm text-brand-900">
                반영했어요. 지원자 {result.applicants}명 · 신규 {result.added}명 · 단계·상태 변경 {result.moved}명 · 삭제 {result.removed}명
              </div>
            )}
            {result && !result.ok && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700">{result.error}</p>}

            {data && plan && (
              <>
                <h3 className="mb-2 mt-5 text-[15px] font-semibold">열 매칭</h3>
                <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 md:grid-cols-3">
                  {FIELDS.map((f) => (
                    <label key={f.key} className="block">
                      <span className="label">
                        {f.label}
                        {!f.required && " (선택)"}
                      </span>
                      <select
                        className="input"
                        value={data.cols[f.key]}
                        onChange={(e) => setData({ ...data, cols: { ...data.cols, [f.key]: Number(e.target.value) } })}
                      >
                        <option value={-1}>{f.required ? "선택하세요" : "없음"}</option>
                        {data.heads.map((h, i) => (
                          <option key={i} value={i}>
                            {h || `열 ${i + 1}`}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>

                <h3 className="mb-1 mt-6 text-[15px] font-semibold">단계 매칭</h3>
                <p className="mb-2 text-[13px] text-ink-500">나인하이어 단계 이름을 대시보드 공통 단계에 맞춰 주세요. 한 번 정하면 다음 업로드부터 기억해요.</p>
                <div className="table-wrap">
                  <table className="w-full text-sm">
                    <thead>
                      <tr>
                        <th className="px-3 py-2">나인하이어 단계</th>
                        <th className="px-3 py-2 text-right">인원</th>
                        <th className="px-3 py-2">대시보드 단계</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.labels.map(([label, n]) => (
                        <tr key={label} className="border-t border-ink-100">
                          <td className="px-3 py-1.5">{label}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{n}</td>
                          <td className="px-3 py-1.5">
                            <select
                              className="input h-9 min-w-[10em]"
                              value={data.stageMap[label] ?? guessStage(label)}
                              onChange={(e) => setData({ ...data, stageMap: { ...data.stageMap, [label]: e.target.value as StageChoice } })}
                            >
                              {STAGE_CHOICES.map(([k, t]) => (
                                <option key={k} value={k}>
                                  {t}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                      {!plan.labels.length && (
                        <tr>
                          <td colSpan={3} className="px-3 py-4 text-center text-ink-400">
                            읽은 지원자가 없어요. 열 매칭을 확인해 주세요.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="mt-5 flex flex-wrap gap-x-5 gap-y-1 text-[15px]">
                  <span>공고 <b className="tabular-nums">{plan.jobs.length}</b>개</span>
                  <span>지원자 <b className="tabular-nums">{plan.applicants.length}</b>명</span>
                  <span>신규 <b className="tabular-nums">{plan.added}</b>명</span>
                  <span>단계·상태 변경 <b className="tabular-nums">{plan.moved}</b>명</span>
                  {data.full && (
                    <>
                      <span>파일에 없어 삭제 <b className="tabular-nums">{plan.removed.length}</b>명</span>
                      <span>마감 처리 공고 <b className="tabular-nums">{plan.closing.length}</b>개</span>
                    </>
                  )}
                </div>
                <label className="mt-3 flex items-start gap-2 text-sm text-ink-600">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4"
                    checked={data.full}
                    onChange={(e) => setData({ ...data, full: e.target.checked })}
                  />
                  이 파일이 전체 지원자 목록이에요. 파일에 없는 지원자는 지우고, 없는 공고는 마감 처리해요.
                </label>
                {missing.length > 0 && <p className="mt-3 text-sm text-red-600">필수 열을 골라 주세요: {missing.join(", ")}</p>}

                <div className="mt-5 flex flex-wrap items-center gap-2">
                  <button type="button" className="btn-primary" onClick={commit} disabled={pending || missing.length > 0 || !plan.applicants.length}>
                    {pending ? "반영 중…" : "대시보드에 반영"}
                  </button>
                  <button type="button" className="btn-secondary" onClick={close} disabled={pending}>
                    취소
                  </button>
                </div>
              </>
            )}

            {(result?.ok || error) && (
              <div className="mt-4">
                <button type="button" className="btn-secondary" onClick={close}>
                  닫기
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
