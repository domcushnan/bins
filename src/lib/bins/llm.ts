/**
 * Minimal Claude Messages API call used by the PDF and web-schedule
 * ingestors to turn council calendars into dates.
 *
 * Configuration:
 *   BINS_ANTHROPIC_API_KEY (or ANTHROPIC_API_KEY)  API key
 *   BINS_ANTHROPIC_MODEL                           model id (default claude-haiku-5-5)
 *   BINS_ANTHROPIC_BASE_URL                        optional gateway base URL that
 *                                                  accepts a Bearer token instead of
 *                                                  x-api-key (e.g. an internal proxy)
 */

const DEFAULT_BASE_URL = 'https://api.anthropic.com/v1';
const DEFAULT_MODEL = 'claude-haiku-5-5';

export async function claudeText(prompt: string, maxTokens: number): Promise<string> {
  const apiKey = process.env.BINS_ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_API_KEY ?? '';
  if (!apiKey) throw new Error('Claude API key not configured (BINS_ANTHROPIC_API_KEY)');

  const gateway = process.env.BINS_ANTHROPIC_BASE_URL?.replace(/\/$/, '');
  const base = gateway || DEFAULT_BASE_URL;
  const auth: Record<string, string> = gateway
    ? { Authorization: `Bearer ${apiKey}` }
    : { 'x-api-key': apiKey };

  const res = await fetch(`${base}/messages`, {
    method: 'POST',
    headers: {
      ...auth,
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: process.env.BINS_ANTHROPIC_MODEL || DEFAULT_MODEL,
      max_tokens: maxTokens,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!res.ok) throw new Error(`Claude API error: ${res.status}`);
  const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
  return data.content?.find(b => typeof b.text === 'string')?.text ?? '';
}
