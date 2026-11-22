// The functions server's router (Supabase edge runtime, see ../Dockerfile).
// /<name> runs that function in its own worker, with its own import map
// (<name>/deno.json). Only Tripley's functions are served.
//
// The AI functions answer within seconds and keep working in the background
// (EdgeRuntime.waitUntil) while a small model reads, so each worker may live
// for a few minutes after it answers.

type UserWorker = { fetch(req: Request): Promise<Response> };
declare const EdgeRuntime: { userWorkers: { create(opts: Record<string, unknown>): Promise<UserWorker> } };

const FUNCTIONS = new Set(['scan-receipt', 'read-booking', 'plan-draft', 'revenuecat-webhook', 'send-push']);
// Where the Dockerfile copies the functions (the runtime's module URL isn't a plain file path).
const ROOT = (Deno.env.get('FUNCTIONS_DIR') ?? '/home/deno/functions').replace(/\/?$/, '/');

const number = (name: string, fallback: number) => {
  const n = Number(Deno.env.get(name) ?? '');
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
// Above the AI timeout (AI_TIMEOUT_MS, 4 minutes by default) plus the time to download and save.
const WORKER_TIMEOUT_MS = number('WORKER_TIMEOUT_MS', 400_000);
const WORKER_MEMORY_MB = number('WORKER_MEMORY_MB', 512);
const IDLE_MS = number('WORKER_IDLE_MS', 60_000);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const fail = (status: number, code: string, message: string) => Response.json({ code, message }, { status, headers: CORS });

function isRetired(e: unknown): boolean {
  const Retired = (Deno.errors as unknown as Record<string, (new (...args: unknown[]) => Error) | undefined>).WorkerAlreadyRetired;
  return !!Retired && e instanceof Retired;
}

console.log(JSON.stringify({ event: 'functions_started', root: ROOT, functions: [...FUNCTIONS] }));

Deno.serve(async (req) => {
  const url = new URL(req.url);
  // The gateway sends /<name>; a direct call may still carry /functions/v1.
  const path = url.pathname.replace(/^\/functions\/v1(?=\/)/, '');
  if (path === '/_internal/health') return Response.json({ ok: true });
  const name = path.split('/')[1] ?? '';
  if (!FUNCTIONS.has(name)) return fail(404, 'NOT_FOUND', 'Requested function was not found');

  const servicePath = `${ROOT}${name}`;
  const env = Deno.env.toObject();
  const call = async (request: Request, retries: number): Promise<Response> => {
    const spare = retries > 0 ? request.clone() : null;
    try {
      const worker = await EdgeRuntime.userWorkers.create({
        servicePath,
        memoryLimitMb: WORKER_MEMORY_MB,
        workerTimeoutMs: WORKER_TIMEOUT_MS,
        noModuleCache: false,
        envVars: Object.entries(env),
        forceCreate: false,
        context: { importMapPath: `${servicePath}/deno.json`, supervisor: { requestAbsentTimeoutMs: IDLE_MS } },
      });
      return await worker.fetch(request);
    } catch (e) {
      // A worker that retired before taking the request: nothing ran yet, so try a fresh one.
      if (spare && isRetired(e)) return call(spare, retries - 1);
      console.error(JSON.stringify({ event: 'function_error', function: name, path: servicePath, error: String((e as Error)?.name ?? e) }));
      return fail(503, 'FUNCTION_ERROR', 'The function could not run. Try again.');
    }
  };
  return call(req, 2);
});
