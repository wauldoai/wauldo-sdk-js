/**
 * Retry-aware fetch wrapper with exponential backoff.
 */

import type { LogLevel } from './http_types.js';
import { HttpError, httpErrorFromResponse } from './errors.js';

/** HTTP status codes eligible for automatic retry */
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

/**
 * Longest `Retry-After` worth waiting for inside one call. Beyond it the server is naming a
 * quota window (a daily quota answers with the time left until it resets), not a pause: the
 * error is thrown at once, and its `retryAfter` says when to come back.
 */
export const MAX_RETRY_AFTER_MS = 30_000;

/** Configuration for the retry fetch wrapper */
export interface RetryConfig {
  baseUrl: string;
  headers: Record<string, string>;
  timeoutMs: number;
  maxRetries: number;
  retryBackoffMs: number;
  onLog: ((level: LogLevel, message: string) => void) | undefined;
  onRequest: ((method: string, path: string) => void) | undefined;
  onResponse: ((status: number, durationMs: number) => void) | undefined;
  onError: ((error: Error) => void) | undefined;
}

/** Execute an HTTP request with retry and exponential backoff. */
export async function fetchWithRetry<T>(
  config: RetryConfig,
  method: string,
  path: string,
  body?: unknown,
  overrideTimeoutMs?: number,
): Promise<T> {
  const effectiveTimeout = overrideTimeoutMs ?? config.timeoutMs;
  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
    try {
      config.onLog?.('debug', `${method} ${path} (attempt ${attempt + 1})`);
      config.onRequest?.(method, path);
      const start = Date.now();
      const isForm = body instanceof FormData;
      const options: RequestInit = {
        method,
        // A form sets its own multipart Content-Type, boundary included.
        headers: isForm ? withoutContentType(config.headers) : config.headers,
        signal: AbortSignal.timeout(effectiveTimeout),
        redirect: 'manual', // never sends the credentials to a redirect target
      };
      if (body !== undefined && method !== 'GET' && method !== 'HEAD') {
        options.body = isForm ? body : JSON.stringify(body);
      }
      const resp = await fetch(`${config.baseUrl}${path}`, options);
      const durationMs = Date.now() - start;
      if (resp.ok) {
        config.onLog?.('debug', `${method} ${path} -> ${resp.status}`);
        config.onResponse?.(resp.status, durationMs);
        return resp.json() as Promise<T>;
      }
      config.onResponse?.(resp.status, durationMs);
      if (
        RETRYABLE_STATUSES.has(resp.status)
        && attempt < config.maxRetries
        && !retryAfterTooLong(resp)
      ) {
        const waitMs = computeBackoff(config.retryBackoffMs, attempt, resp);
        config.onLog?.('warn', `${method} ${path} -> ${resp.status}, retrying in ${waitMs}ms`);
        await sleep(waitMs);
        lastError = httpErrorFromResponse(resp, await resp.text());
        continue;
      }
      const text = await resp.text();
      let message = text;
      try { const j = JSON.parse(text); if (j?.error?.message) message = j.error.message; } catch { /* not JSON: keep the raw body */ }
      config.onLog?.('error', `${method} ${path} -> ${resp.status}: ${message}`);
      const err = httpErrorFromResponse(resp, text);
      config.onError?.(err);
      throw err;
    } catch (err) {
      if (err instanceof TypeError && attempt < config.maxRetries) {
        const waitMs = config.retryBackoffMs * Math.pow(2, attempt);
        config.onLog?.('warn', `${method} ${path} network error, retrying in ${waitMs}ms`);
        await sleep(waitMs);
        lastError = err;
        continue;
      }
      if (err instanceof Error && !(err instanceof HttpError)) {
        config.onError?.(err);
      }
      throw err;
    }
  }
  const finalErr = lastError ?? new Error('Request failed after retries');
  config.onError?.(finalErr);
  throw finalErr;
}

function withoutContentType(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => name.toLowerCase() !== 'content-type'),
  );
}

function retryAfterTooLong(resp: Response): boolean {
  const seconds = Number(resp.headers.get('Retry-After') ?? '');
  return Number.isFinite(seconds) && seconds * 1_000 > MAX_RETRY_AFTER_MS;
}

function computeBackoff(retryBackoffMs: number, attempt: number, resp: Response): number {
  const retryAfter = resp.headers.get('Retry-After');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (!Number.isNaN(seconds) && seconds > 0) {
      return seconds * 1_000;
    }
  }
  return retryBackoffMs * Math.pow(2, attempt);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
