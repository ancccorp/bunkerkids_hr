import { after, NextResponse } from "next/server";
import { setOutboundCount, slackPrompt } from "@/lib/recruiting-db";
import { confirmText, slackPost, slackReady, verifySlack } from "@/lib/slack";
import { CHANNELS, kstStamp, parseCountsMessage } from "@/lib/ta";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";

type SlackEvent = { type?: string; subtype?: string; bot_id?: string; user?: string; text?: string; ts?: string; thread_ts?: string; channel?: string };

/**
 * Slack Events API 수신. 알림 메시지(slack_prompts)에 단 스레드 답장만 읽어
 * "링크드인 12 리멤버 3 …"을 그 날짜의 아웃바운드 발송 수로 반영하고, 스레드에 확인 답장을 단다.
 */
export async function POST(req: Request) {
  const body = await req.text();
  if (!verifySlack(body, req.headers.get("x-slack-request-timestamp"), req.headers.get("x-slack-signature"))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let payload: { type?: string; challenge?: string; event?: SlackEvent };
  try {
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  if (payload.type === "url_verification") return NextResponse.json({ challenge: payload.challenge });
  // Slack 은 3초 안에 응답이 없으면 다시 보낸다: 재전송은 무시 (첫 요청에서 처리)
  if (req.headers.get("x-slack-retry-num")) return NextResponse.json({ ok: true });

  const ev = payload.event;
  if (payload.type === "event_callback" && ev?.type === "message" && (!ev.subtype || ev.subtype === "thread_broadcast") && !ev.bot_id && ev.thread_ts && ev.thread_ts !== ev.ts && slackReady()) {
    after(() => handleReply(ev));
  }
  return NextResponse.json({ ok: true });
}

async function handleReply(ev: SlackEvent) {
  const prompt = await slackPrompt(ev.thread_ts!);
  if (!prompt || prompt.channel !== ev.channel) return;
  const counts = parseCountsMessage(ev.text ?? "");
  if (!Object.keys(counts).length) {
    await slackPost({ channel: prompt.channel, thread_ts: prompt.ts, text: "숫자를 찾지 못했어요. 예) `링크드인 12 리멤버 3 레퍼럴 1 헤드헌터 2`" });
    return;
  }
  const by = `Slack ${ev.user ?? ""}`.trim();
  const stamp = kstStamp();
  for (const c of CHANNELS) if (counts[c.key] != null) await setOutboundCount(prompt.date, c.key, counts[c.key]!, by, stamp);
  await audit(null, "recruit.outbound", `아웃바운드 발송 수 입력 (Slack): ${prompt.date}`);
  await slackPost({ channel: prompt.channel, thread_ts: prompt.ts, text: confirmText(prompt.date, counts) });
}
