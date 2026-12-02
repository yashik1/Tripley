/**
 * Request limits for the web server's public routes (shared trip pages, their
 * photos and cards, calendar feeds), counted in the database (rate_hit() in
 * 20261222000100_rate_limits.sql) so they hold across restarts, deploys and
 * several copies of the server. If the database can't be reached, a per-process
 * count in memory takes over until it can, so a database hiccup never takes
 * the pages down and never lifts the limits entirely.
 *
 * Visitor addresses are never stored: buckets hold a hash of them.
 */
const crypto = require('crypto');

/**
 * The visitor's address. Behind Railway's edge (RAILWAY_ENVIRONMENT is set
 * there, or TRUST_PROXY=1), X-Real-IP is what the edge saw: it replaces any
 * X-Real-IP or X-Forwarded-For the client sent (checked on Railway, 2 Dec 2026).
 * Anywhere else, forwarding headers are ignored and the connection's own
 * address is used, so they can't be faked to dodge a limit.
 */
function clientAddress(req, env = process.env) {
  const behindProxy = env.TRUST_PROXY === '1' || (!!env.RAILWAY_ENVIRONMENT && env.TRUST_PROXY !== '0');
  if (behindProxy) {
    const real = String(req.headers['x-real-ip'] || '').trim();
    if (real) return real;
    const first = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (first) return first;
  }
  return String((req.socket && req.socket.remoteAddress) || 'unknown');
}

/** The bucket for a kind of request from one address: 'share:<hash>'. */
function bucketFor(kind, address) {
  return `${kind}:${crypto.createHash('sha256').update(String(address)).digest('hex').slice(0, 32)}`;
}

/** A per-process fixed-window count: the fallback when the database is out of reach. */
function memoryCounter() {
  const hits = new Map();
  return (bucket, limit, windowSeconds, count = true, now = Date.now()) => {
    const hit = hits.get(bucket);
    const fresh = !hit || hit.reset <= now;
    if (!count) return fresh ? true : hit.count < limit;
    if (fresh) {
      if (hits.size > 10_000) hits.clear();
      hits.set(bucket, { count: 1, reset: now + windowSeconds * 1000 });
      return 1 <= limit;
    }
    hit.count += 1;
    return hit.count <= limit;
  };
}

/**
 * allow(kind, address, limit, windowSeconds, count = true) → Promise<boolean>.
 * `query` runs SQL against the database (injected in tests); without one and
 * without DATABASE_URL, only the in-memory count is used.
 */
function makeLimiter({ env = process.env, query = null, log = (e) => console.log(JSON.stringify(e)) } = {}) {
  const memory = memoryCounter();
  let run = query;
  if (!run && env.DATABASE_URL) {
    let pool = null;
    run = (sql, params) => {
      if (!pool) {
        const { Pool } = require('pg');
        pool = new Pool({ connectionString: env.DATABASE_URL, max: 3, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 3_000 });
        pool.on('error', () => undefined);
      }
      return pool.query(sql, params);
    };
  }
  let lastWarning = 0;
  return async function allow(kind, address, limit, windowSeconds, count = true) {
    const bucket = bucketFor(kind, address);
    if (run) {
      try {
        const { rows } = await run('select public.rate_hit($1, $2, $3, $4) as ok', [bucket, limit, windowSeconds, count]);
        return rows[0] && rows[0].ok === true;
      } catch (e) {
        if (Date.now() - lastWarning > 60_000) {
          lastWarning = Date.now();
          log({ event: 'rate_limit_fallback', kind, error: String((e && e.message) || e).slice(0, 120) });
        }
      }
    }
    return memory(bucket, limit, windowSeconds, count);
  };
}

module.exports = { clientAddress, bucketFor, memoryCounter, makeLimiter };
