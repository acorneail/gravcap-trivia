/**
 * Fetch a URL on the back office. Prefer the BACKOFFICE service binding: a Worker fetch() to another
 * *.workers.dev URL on this same account does not reach it (live that call returned HTTP 404).
 * A custom fetchFn (tests, local) still wins when one is passed.
 */
export async function boFetch(env, url, { headers = {}, fetchFn = fetch, timeoutMs = 4000 } = {}) {
  const signal = AbortSignal.timeout(timeoutMs);
  if (fetchFn === fetch && env.BACKOFFICE?.fetch) return env.BACKOFFICE.fetch(new Request(url, { headers, signal }));
  return fetchFn(url, { headers, signal, cf: { cacheTtl: 60, cacheEverything: true } });
}
