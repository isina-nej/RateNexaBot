const ALLOWED_HOSTS = new Set(['api.frankfurter.dev', 'api.coingecko.com', 'pro-api.coingecko.com']);
const platformFetch = (...args) => import('sdk').then(({ fetch }) => fetch(...args));

export async function getJson(url, { headers = {}, timeoutMs = 8000, retries = 1 } = {}) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname)) throw new Error('Provider URL is not allowed');
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await Promise.race([
        platformFetch(url, { headers }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Provider timeout')), timeoutMs)),
      ]);
      if (!response.ok) {
        const error = new Error(`Provider HTTP ${response.status}`);
        error.status = response.status;
        if (response.status === 429 || response.status >= 500) { lastError = error; continue; }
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
