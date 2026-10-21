const ALLOWED_HOSTS = new Set(['api.frankfurter.dev', 'api.coingecko.com', 'pro-api.coingecko.com', 'raw.githubusercontent.com']);
const delay = (ms) => typeof setTimeout === 'function' ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();

export async function getJson(url, { headers = {}, timeoutMs = 8000, retries = 1, requester = globalThis.fetch } = {}) {
  const match = String(url).match(/^https:\/\/([^/]+)(?:\/|$)/i);
  if (!match || !ALLOWED_HOSTS.has(match[1].toLowerCase())) throw new Error('Provider URL is not allowed');
  if (typeof requester !== 'function') throw new Error('Runtime fetch is unavailable');
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = typeof setTimeout === 'function'
        ? await Promise.race([requester(url, { headers }), new Promise((_, reject) => setTimeout(() => reject(new Error('Provider timeout')), timeoutMs))])
        : await requester(url, { headers });
      if (!response.ok) {
        const error = new Error(`Provider HTTP ${response.status}`);
        error.status = response.status;
        if (response.status === 408 || response.status === 429 || response.status >= 500) {
          lastError = error;
          if (attempt < retries) {
            const retryAfter = Number(response.headers?.get?.('retry-after') || 0);
            await delay(Math.min(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 100 * (attempt + 1), 2000));
          }
          continue;
        }
        throw error;
      }
      const body = await response.json();
      if (body === null || typeof body !== 'object') throw new Error('Provider returned invalid JSON');
      return body;
    } catch (error) { lastError = error; }
  }
  throw lastError || new Error('Provider unavailable');
}

export function providerError(error, provider) {
  const mapped = new Error(`${provider} unavailable`);
  mapped.code = error?.status === 429 ? 'RATE_LIMITED' : 'PROVIDER_UNAVAILABLE';
  mapped.provider = provider;
  return mapped;
}
