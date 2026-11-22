// Claude, for when AI_PROVIDER=anthropic. Loaded only then, so the functions
// start without an Anthropic key. Turning this on sends photos and documents to
// Anthropic: the privacy policy (src/lib/legal.ts) must say so first.

import Anthropic from '@anthropic-ai/sdk';
import { requireEnv } from './env.ts';
import { toBase64, type AiConfig, type AiJob } from './ai.ts';
import type { AiReadResult } from './scan.ts';

let client: Anthropic | null = null;

export async function askClaude(job: AiJob, cfg: AiConfig): Promise<AiReadResult> {
  client ??= new Anthropic({ apiKey: requireEnv('ANTHROPIC_API_KEY'), maxRetries: 1 });
  const content: Anthropic.Beta.Messages.BetaContentBlockParam[] = [];
  for (const image of job.images ?? []) {
    content.push({ type: 'image', source: { type: 'base64', media_type: image.mediaType, data: toBase64(image.data) } });
  }
  if (job.pdf) content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: toBase64(job.pdf) } });
  content.push({ type: 'text', text: job.prompt });

  let response: Anthropic.Beta.Messages.BetaMessage;
  try {
    response = await client.beta.messages.create(
      {
        model: cfg.model,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: job.effort ?? 'low', format: { type: 'json_schema', schema: job.schema } },
        messages: [{ role: 'user', content }],
      },
      { timeout: cfg.timeoutMs },
    );
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return { ok: false, reason: 'busy' };
    if (err instanceof Anthropic.APIConnectionTimeoutError) return { ok: false, reason: 'timeout' };
    if (err instanceof Anthropic.APIConnectionError) return { ok: false, reason: 'failed' };
    if (err instanceof Anthropic.APIError) {
      console.error(JSON.stringify({ event: 'anthropic_error', kind: job.kind, status: err.status ?? 0 }));
      return { ok: false, reason: (err.status ?? 0) >= 500 ? 'busy' : 'failed' };
    }
    throw err;
  }

  if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') {
    console.warn(JSON.stringify({ event: 'ai_not_read', kind: job.kind, stop_reason: response.stop_reason }));
    return { ok: false, reason: 'unreadable' };
  }
  const text = response.content.find((b) => b.type === 'text');
  try {
    return { ok: true, data: JSON.parse(text && text.type === 'text' ? text.text : '') };
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
}
