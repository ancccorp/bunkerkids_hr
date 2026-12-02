import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { saveSlackPrompt } from "@/lib/recruiting-db";
import { reminderText, slackConfig, slackPost, slackReady } from "@/lib/slack";
import { kstStamp, kstToday } from "@/lib/ta";

export const dynamic = "force-dynamic";

/** Vercel Cron (vercel.json) 이 평일 18:00(한국)에 호출: Slack 채널에 오늘 발송 수 입력 알림을 보낸다. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  const given = req.headers.get("authorization") ?? "";
  const want = `Bearer ${secret}`;
  if (!secret || given.length !== want.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want))) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!slackReady()) return NextResponse.json({ ok: false, error: "slack_not_configured" }, { status: 503 });
  const date = kstToday();
  const { channel } = slackConfig();
  const msg = await slackPost({ channel, text: reminderText(date) });
  // DM(U…)으로 보내면 실제 대화 ID(D…)가 돌아온다: 답장은 그 ID 로 오므로 그것을 저장한다
  if (msg.ts) await saveSlackPrompt(msg.ts, msg.channel ?? channel, date, kstStamp());
  return NextResponse.json({ ok: true, date });
}
