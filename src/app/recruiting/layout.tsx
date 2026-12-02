import Link from "next/link";
import { LayoutGrid, LogOut } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { logout } from "@/app/actions";
import { isDemo } from "@/lib/demo";
import { Avatar } from "@/components/ui";
import { TaNav } from "@/components/recruiting/TaNav";

export const metadata = { title: "TA · 벙커키즈" };

/** TA 는 HR 과 별개 화면: 상단 바만 두고 넓게 쓴다. 지원자 개인정보가 있어 관리자 전용. */
export default async function RecruitingLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAdmin();
  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 z-30 border-b border-ink-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1400px] items-center justify-between gap-3 px-4 sm:px-8">
          <Link href="/recruiting" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-ink-900 text-sm font-bold text-white">B</span>
            <span className="text-[15px] font-bold">TA</span>
          </Link>
          <div className="flex items-center gap-1">
            <Link href="/start" className="btn-ghost" title="서비스 선택">
              <LayoutGrid size={16} /> <span className="hidden sm:inline">서비스 선택</span>
            </Link>
            <span className="ml-1 hidden items-center gap-2 px-2 sm:flex">
              <Avatar name={me.name} color={me.color} size={28} />
              <span className="text-sm font-medium">{me.name}</span>
            </span>
            <form action={logout}>
              <button className="btn-ghost h-9 w-9 p-0" aria-label="로그아웃" title="로그아웃">
                <LogOut size={16} />
              </button>
            </form>
          </div>
        </div>
        <TaNav />
      </header>
      {isDemo() && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-800">
          체험판입니다. 공고·지원자는 가상 데이터이고, 업로드한 내용은 서버가 다시 시작되면 처음 상태로 돌아가요.
        </div>
      )}
      {children}
    </div>
  );
}
