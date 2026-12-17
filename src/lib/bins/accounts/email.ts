/**
 * Sign-in emails, sent through Resend's HTTP API (no SDK needed).
 * Needs BINS_RESEND_API_KEY and BINS_EMAIL_FROM (a sender on a domain
 * verified in Resend, e.g. "Bin days <bins@example.com>").
 */
import { LOGIN_TOKEN_MINUTES } from './config';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function emailConfigured(): boolean {
  return Boolean(process.env.BINS_RESEND_API_KEY && process.env.BINS_EMAIL_FROM);
}

export async function sendSignInEmail(to: string, link: string, fetchImpl: FetchLike = fetch): Promise<void> {
  const key = process.env.BINS_RESEND_API_KEY;
  const from = process.env.BINS_EMAIL_FROM;
  if (!key || !from) {
    if (process.env.NODE_ENV !== 'production') {
      console.info(`[bins/accounts] Email not configured. Sign-in link for local testing: ${link}`);
      return;
    }
    throw new Error('Email sending is not configured');
  }

  const text = [
    'Here is your link to sign in to Bin days:',
    '',
    link,
    '',
    `It works once and expires in ${LOGIN_TOKEN_MINUTES} minutes.`,
    "If you didn't ask for this, you can ignore this email.",
  ].join('\n');

  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;color:#1A1917;background:#F8F6F1;padding:24px">
<div style="max-width:460px;margin:0 auto;background:#fff;border-radius:14px;padding:28px">
<h1 style="font-size:20px;margin:0 0 12px;color:#1F362D">Sign in to Bin days</h1>
<p style="margin:0 0 20px;line-height:1.5">Press the button to sign in. The link works once and expires in ${LOGIN_TOKEN_MINUTES} minutes.</p>
<p style="margin:0 0 24px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#F2C14E;color:#1F362D;font-weight:700;text-decoration:none;padding:12px 20px;border-radius:12px">Sign in</a></p>
<p style="margin:0;font-size:13px;color:#6B6860">If you didn't ask for this, you can ignore this email.</p>
</div></body></html>`;

  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject: 'Your sign-in link for Bin days', text, html }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Resend returned ${res.status}: ${detail.slice(0, 200)}`);
  }
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
