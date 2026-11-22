// Picks the AI from the environment (Ollama by default, Claude with
// AI_PROVIDER=anthropic) and runs slow answers in the background.

import { aiConfig, askOllama, type AiJob, type OllamaTools } from './ai.ts';
import { envNumber } from './env.ts';
import type { AiReadResult } from './scan.ts';

const log = (event: string, fields: Record<string, string | number | boolean>) => console.log(JSON.stringify({ event, ...fields }));

/** Asks the configured AI. `tools.pdfText` is needed for PDFs with Ollama. */
export async function askAi(job: AiJob, tools: Omit<OllamaTools, 'log'> = {}): Promise<AiReadResult> {
  const cfg = aiConfig((name) => Deno.env.get(name));
  if (cfg.provider === 'anthropic') {
    const { askClaude } = await import('./ai-anthropic.ts');
    return askClaude(job, cfg);
  }
  return askOllama(job, cfg, { ...tools, log });
}

/**
 * Keeps the function running after it has answered, until `work` settles
 * (Supabase's edge runtime). Undefined elsewhere, and then everything waits.
 */
export function backgroundRunner(): ((work: Promise<unknown>) => void) | undefined {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => unknown } }).EdgeRuntime;
  if (!rt || typeof rt.waitUntil !== 'function') return undefined;
  return (work) => void rt.waitUntil!(work);
}

/** How long to wait for a quick answer before carrying on in the background (ms). */
export const inlineWaitMs = () => envNumber('AI_INLINE_WAIT_MS', 8000);
