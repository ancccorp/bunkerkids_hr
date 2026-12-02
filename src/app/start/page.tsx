import Link from "next/link";
import { ArrowRight, BriefcaseBusiness, Lock, LogOut, Users } from "lucide-react";
import { currentUser } from "@/lib/auth";
import { logout } from "@/app/actions";
import { isDemo } from "@/lib/demo";
import { Avatar } from "@/components/ui";

export const metadata = { title: "서비스 선택 · 벙커키즈" };

/** 로그인 직후: HR 시스템과 채용 현황 중 하나를 고른다. */
export default async function StartPage() {
  const me = await currentUser();
  const admin = me.role === "admin";

  const card = "group card flex min-h-[220px] flex-col p-6 transition sm:p-7";
  return (
    <div className="flex min-h-screen flex-col">
      {isDemo() && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-800">
          체험판입니다. 모든 사람·지원자·금액은 가상 데이터이며 서버가 다시 시작되면 처음 상태로 돌아가요.
        </div>
      )}
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-10 sm:px-8">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Avatar name={me.name} color={me.color} size={40} />
            <div>
              <h1 className="text-[26px] font-bold leading-tight tracking-[-0.02em]">{me.name}님, 어디로 갈까요?</h1>
              <p className="text-sm text-ink-500">한 번 로그인으로 두 서비스를 모두 쓸 수 있어요.</p>
            </div>
          </div>
          <form action={logout}>
            <button className="btn-ghost">
              <LogOut size={16} /> 로그아웃
            </button>
          </form>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Link href="/" className={`${card} hover:-translate-y-0.5 hover:shadow-pop`}>
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <Users size={22} />
            </span>
            <h2 className="mt-5 text-xl font-bold">벙커키즈 HR</h2>
            <p className="mt-1.5 text-sm text-ink-500">공지, 근무, 휴가, 결재, 급여, 증명서</p>
            <span className="mt-auto flex items-center gap-1 pt-6 text-sm font-semibold text-ink-900">
              들어가기 <ArrowRight size={16} className="transition group-hover:translate-x-0.5" />
            </span>
          </Link>

          {admin ? (
            <Link href="/recruiting" className={`${card} hover:-translate-y-0.5 hover:shadow-pop`}>
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#ffe600] text-ink-900">
                <BriefcaseBusiness size={22} />
              </span>
              <h2 className="mt-5 text-xl font-bold">채용 현황</h2>
              <p className="mt-1.5 text-sm text-ink-500">모든 공고의 파이프라인을 한눈에, 나인하이어 엑셀로 매일 갱신</p>
              <span className="mt-auto flex items-center gap-1 pt-6 text-sm font-semibold text-ink-900">
                들어가기 <ArrowRight size={16} className="transition group-hover:translate-x-0.5" />
              </span>
            </Link>
          ) : (
            <div className={`${card} bg-ink-50 text-ink-500`} aria-disabled>
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-ink-100 text-ink-400">
                <Lock size={20} />
              </span>
              <h2 className="mt-5 text-xl font-bold text-ink-700">채용 현황</h2>
              <p className="mt-1.5 text-sm">지원자 개인정보가 있어 관리자만 볼 수 있어요. 필요하면 관리자에게 권한을 요청해 주세요.</p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
