import { headers } from "next/headers";
import { CircleCheck, CircleDashed } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { taSetting } from "@/lib/recruiting-db";
import { getMeetings } from "@/lib/calendar";
import { slackConfig } from "@/lib/slack";
import { isDemo } from "@/lib/demo";
import { saveTaCalendar } from "@/app/actions";
import { PageShell } from "@/components/ui";

export const metadata = { title: "설정 · TA" };

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      {ok ? <CircleCheck size={16} className="mt-0.5 shrink-0 text-brand-600" /> : <CircleDashed size={16} className="mt-0.5 shrink-0 text-ink-400" />}
      <span>{children}</span>
    </li>
  );
}

export default async function TaSettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const ics = await taSetting("ta_calendar_ics");
  const cal = ics ? await getMeetings({ fresh: !!sp.saved }) : null;
  const slack = slackConfig();
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host") ?? "hr.example.com"}`;
  const masked = ics ? ics.replace(/(\/ical\/[^/]{3})[^/]*(\/private-)[^/]{4}[^/]*/, "$1…$2••••") : "";

  return (
    <PageShell>
      <h1 className="mb-6 text-[clamp(28px,3.4vw,40px)] font-bold leading-tight tracking-[-0.02em]">TA 설정</h1>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5 sm:p-6">
          <h2 className="text-lg font-bold">Bob의 캘린더 연결</h2>
          <p className="mt-1 text-sm text-ink-500">
            제목이 <b>[미팅형식] 포지션 이름 - 채널</b>인 일정만 읽어요. 예) [커피챗] PM 홍길동 - 링크드인
          </p>
          {(sp.error === "ics" || sp.error === "empty") && (
            <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {sp.error === "empty" ? "주소를 붙여넣어 주세요." : "Google 캘린더의 비공개 주소(iCal 형식)만 넣을 수 있어요."} {sp.error === "ics" && "https://calendar.google.com/calendar/ical/…/basic.ics 형태예요."}
            </p>
          )}
          {cal && (
            <p className={`mt-3 rounded-lg px-3 py-2 text-sm ${cal.error ? "bg-red-50 text-red-700" : "bg-brand-50 text-brand-900"}`}>
              {cal.error ?? `연결됨 · 형식에 맞는 일정 ${cal.meetings.length}개를 읽었어요.`}
            </p>
          )}
          <form action={saveTaCalendar} className="mt-4 space-y-2">
            <label className="label" htmlFor="ics">비공개 주소 (iCal 형식)</label>
            <input id="ics" name="ics" type="url" className="input" placeholder={masked || "https://calendar.google.com/calendar/ical/…/basic.ics"} autoComplete="off" />
            <div className="flex flex-wrap gap-2 pt-1">
              <button className="btn-primary">{ics ? "새 주소로 바꾸기" : "연결"}</button>
              {ics && (
                <button name="op" value="clear" className="btn-secondary" formNoValidate>
                  연결 해제
                </button>
              )}
            </div>
          </form>
          <ol className="mt-5 list-decimal space-y-1 pl-5 text-sm text-ink-600">
            <li>Google 캘린더 › 설정 › 왼쪽 &apos;내 캘린더의 설정&apos;에서 Bob 캘린더 선택</li>
            <li>&apos;캘린더 통합&apos; › <b>비공개 주소(iCal 형식)</b> 복사</li>
            <li>위 칸에 붙여넣고 연결. 10분마다 새로 읽어요.</li>
          </ol>
          <p className="mt-3 text-[13px] text-ink-500">
            이 주소를 아는 사람은 캘린더 전체를 볼 수 있어요. 관리자만 볼 수 있는 이 화면에만 넣고, 유출되면 같은 화면에서 &apos;재설정&apos;한 뒤 새 주소로 바꿔 주세요.
            {isDemo() && " 체험판에서는 서버가 다시 시작되면 지워져요."}
          </p>
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="text-lg font-bold">Slack 알림 (발송 수 입력)</h2>
          <p className="mt-1 text-sm text-ink-500">평일 18:00에 채널로 알림을 보내고, 그 메시지에 단 답장을 읽어 그날 발송 수로 반영해요.</p>
          <ul className="mt-4 space-y-1.5 text-sm">
            <Check ok={!!slack.token}>SLACK_BOT_TOKEN (봇 토큰, xoxb-…)</Check>
            <Check ok={!!slack.secret}>SLACK_SIGNING_SECRET</Check>
            <Check ok={!!slack.channel}>SLACK_CHANNEL_ID (채널 ID C… 또는 DM 받을 사람의 사용자 ID U…)</Check>
            <Check ok={!!process.env.CRON_SECRET}>CRON_SECRET (예약 알림 보호용 임의 문자열)</Check>
          </ul>
          <ol className="mt-5 list-decimal space-y-1.5 pl-5 text-sm text-ink-600">
            <li>api.slack.com/apps › Create New App (From scratch)</li>
            <li>OAuth &amp; Permissions › Bot Token Scopes: <code>chat:write</code>, <code>channels:history</code> (비공개 채널이면 <code>groups:history</code>) › 워크스페이스에 설치</li>
            <li>
              Event Subscriptions 켜기 › Request URL: <code className="break-all">{origin}/api/slack/events</code> › Subscribe to bot events:{" "}
              <code>message.channels</code> (비공개면 <code>message.groups</code>)
            </li>
            <li>채널로 받기: 채널에 봇 초대 (/invite @앱이름) 후 채널 ID 복사. DM으로 받기: 받을 사람의 프로필 › ⋮ › 멤버 ID 복사, <code>im:history</code> 권한과 <code>message.im</code> 이벤트 추가, App Home › Messages Tab 켜기</li>
            <li>Vercel › Settings › Environment Variables (Production)에 위 4개 값 넣고 다시 배포</li>
          </ol>
          <p className="mt-3 text-[13px] text-ink-500">
            Slack 연결과 예약 알림은 <b>운영(Production) 배포</b>에서만 동작해요. 미리보기 주소는 Vercel 보호에 막혀 Slack이 들어올 수 없고, 체험판 데이터는 재시작 때 지워져요.
          </p>
        </section>
      </div>
    </PageShell>
  );
}
