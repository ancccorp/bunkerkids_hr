import "server-only";
import crypto from "node:crypto";
import { CHANNELS, CHANNEL_NAME, type Channel } from "./ta";

/**
 * Slack 연동 (아웃바운드 발송 수 입력).
 *  SLACK_BOT_TOKEN       봇 토큰 (xoxb-…, 권한: chat:write, channels:history 또는 groups:history)
 *  SLACK_SIGNING_SECRET  앱 Basic Information › Signing Secret
 *  SLACK_CHANNEL_ID      알림을 보낼 곳. 채널 ID(C…, 봇 초대 필요) 또는 받는 사람의 사용자 ID(U…, 봇 DM)
 *                        DM 이면 im:history 권한과 message.im 이벤트, App Home 의 메시지 탭이 필요하다
 *  CRON_SECRET           Vercel Cron 이 알림 API 를 부를 때 쓰는 비밀값
 */
export function slackConfig() {
  return {
    token: process.env.SLACK_BOT_TOKEN ?? "",
    secret: process.env.SLACK_SIGNING_SECRET ?? "",
    channel: process.env.SLACK_CHANNEL_ID ?? "",
  };
}
export const slackReady = () => {
  const c = slackConfig();
  return !!(c.token && c.secret && c.channel);
};

/** Slack 요청 서명 확인 (5분 이내, HMAC-SHA256) */
export function verifySlack(body: string, timestamp: string | null, signature: string | null, secret = slackConfig().secret) {
  if (!secret || !timestamp || !signature) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const mine = "v0=" + crypto.createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex");
  const a = Buffer.from(mine);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function slackPost(payload: { channel: string; text: string; thread_ts?: string }) {
  const res = await fetch("https://slack.com/api/chat.postMessage", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8", Authorization: `Bearer ${slackConfig().token}` },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  const json = (await res.json()) as { ok: boolean; ts?: string; channel?: string; error?: string };
  if (!json.ok) throw new Error(`Slack 오류: ${json.error ?? res.status}`);
  return json;
}

export function reminderText(date: string) {
  const d = `${+date.slice(5, 7)}월 ${+date.slice(8, 10)}일`;
  return [
    `:mailbox_with_mail: *${d} 아웃바운드 콜드메시지 발송 수*를 이 메시지에 *답장(스레드)*으로 남겨 주세요.`,
    `예) \`링크드인 12 리멤버 3 레퍼럴 1 헤드헌터 2\`  (숫자 4개만 써도 이 순서로 반영돼요)`,
    `다시 답장하면 마지막 값으로 바뀌어요. TA › 아웃바운드에서도 고칠 수 있어요.`,
  ].join("\n");
}

export function confirmText(date: string, counts: Partial<Record<Channel, number>>) {
  const parts = CHANNELS.filter((c) => counts[c.key] != null).map((c) => `${CHANNEL_NAME[c.key]} ${counts[c.key]}`);
  return `:white_check_mark: ${+date.slice(5, 7)}월 ${+date.slice(8, 10)}일 반영했어요 — ${parts.join(" · ")}`;
}
