// A small model on a CPU can take a minute or two, longer than proxies keep a
// request open. So the functions answer within a few seconds either way: with
// the result when the AI was quick, or "working" while it carries on in the
// background. The app then checks back (the ai_request_status database call),
// which returns the result, or why it failed, once it's done.

import { json } from './http.ts';

/** The reply while the AI is still working on `requestId`. */
export function working(requestId: string): Response {
  return json({ status: 'working', request_id: requestId }, 202);
}

/**
 * `job`'s response if it's ready within `waitMs`; otherwise "working", with the
 * job left to finish in the background. Without a background runner (tests,
 * other runtimes) it just waits. `job` must not reject.
 */
export async function answerOrContinue(
  job: Promise<Response>,
  requestId: string,
  opts: { background?: (work: Promise<unknown>) => void; waitMs: number },
): Promise<Response> {
  if (!opts.background) return job;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), opts.waitMs);
  });
  const first = await Promise.race([job, late]);
  clearTimeout(timer);
  if (first) return first;
  opts.background(job);
  return working(requestId);
}
