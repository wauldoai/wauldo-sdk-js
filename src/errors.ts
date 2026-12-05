/**
 * Custom errors for Wauldo SDK
 */

/**
 * Base error class for all Wauldo errors
 */
export class WauldoError extends Error {
  readonly code: number | undefined;
  readonly data: unknown;

  constructor(message: string, code?: number, data?: unknown) {
    super(message);
    this.name = 'WauldoError';
    this.code = code;
    this.data = data;
    Object.setPrototypeOf(this, WauldoError.prototype);
  }

  override toString(): string {
    if (this.code !== undefined) {
      return `[${this.code}] ${this.message}`;
    }
    return this.message;
  }
}

/**
 * Thrown when connection to MCP server fails
 */
export class ConnectionError extends WauldoError {
  constructor(message = 'Failed to connect to MCP server') {
    super(message, -32000);
    this.name = 'ConnectionError';
    Object.setPrototypeOf(this, ConnectionError.prototype);
  }
}

/**
 * Thrown when server returns an error response
 */
export class ServerError extends WauldoError {
  constructor(message: string, code?: number, data?: unknown) {
    super(message, code, data);
    this.name = 'ServerError';
    Object.setPrototypeOf(this, ServerError.prototype);
  }
}

/** An HTTP error response from the Wauldo API. */
export class HttpError extends ServerError {
  constructor(
    public status: number,
    public statusText: string,
    public body: string,
  ) {
    super(`HTTP ${status} ${statusText}: ${body}`, status, body);
    this.name = 'HttpError';
    Object.setPrototypeOf(this, HttpError.prototype);
  }

  override toString(): string {
    return `${this.name}: ${this.message}`;
  }
}

/** A final HTTP 429 with retry timing and quota counters when supplied. */
export class RateLimitError extends HttpError {
  readonly retryAfter: number | null;
  readonly limit: number | null;
  readonly remaining: number | null;
  readonly resetAt: number | null;

  constructor(statusText: string, body: string, headers: Headers) {
    super(429, statusText, body);
    this.name = 'RateLimitError';
    const details = rateLimitDetails(body);
    this.retryAfter = headerNumber(headers, 'retry-after')
      ?? details.retry_after_seconds
      ?? details.retry_after
      ?? headerNumber(headers, 'ratelimit-reset')
      ?? null;
    this.limit = headerNumber(headers, 'ratelimit-limit')
      ?? headerNumber(headers, 'x-ratelimit-limit')
      ?? details.limit
      ?? null;
    this.remaining = headerNumber(headers, 'ratelimit-remaining')
      ?? headerNumber(headers, 'x-ratelimit-remaining')
      ?? details.remaining
      ?? (this.limit !== null && details.current !== undefined
        ? Math.max(0, this.limit - details.current)
        : null);
    this.resetAt = headerNumber(headers, 'x-ratelimit-reset')
      ?? details.reset_at_unix
      ?? details.reset_at
      ?? null;
    Object.setPrototypeOf(this, RateLimitError.prototype);
  }
}

/** Preserve HTTP status, response body, and rate-limit metadata. */
export function httpErrorFromResponse(response: Response, body: string): HttpError {
  return response.status === 429
    ? new RateLimitError(response.statusText, body, response.headers)
    : new HttpError(response.status, response.statusText, body);
}

function headerNumber(headers: Headers, name: string): number | null {
  const value = headers.get(name);
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function rateLimitDetails(body: string): Record<string, number> {
  try {
    const parsed = JSON.parse(body);
    const error = parsed?.error;
    const details = error?.details;
    const candidates: Record<string, unknown> = {
      limit: details?.limit,
      remaining: details?.remaining,
      current: details?.current,
      reset_at: details?.reset_at,
      reset_at_unix: details?.reset_at_unix,
      retry_after: error?.retry_after,
      retry_after_seconds: details?.retry_after_seconds,
    };
    return Object.fromEntries(Object.entries(candidates).filter(
      (entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] >= 0,
    ));
  } catch {
    return {};
  }
}

/**
 * Thrown when input validation fails
 */
export class ValidationError extends WauldoError {
  readonly field: string | undefined;

  constructor(message: string, field?: string) {
    super(message, -32602);
    this.name = 'ValidationError';
    this.field = field;
    Object.setPrototypeOf(this, ValidationError.prototype);
  }
}

/**
 * Thrown when operation times out
 */
export class TimeoutError extends WauldoError {
  readonly timeout: number | undefined;

  constructor(message = 'Operation timed out', timeout?: number) {
    super(message, -32001);
    this.name = 'TimeoutError';
    this.timeout = timeout;
    Object.setPrototypeOf(this, TimeoutError.prototype);
  }
}

/**
 * Thrown by `AgentsClient.waitForTask`, `runAndWait` and the fallback of
 * `streamTask` when a task has not settled within the wait. The task itself
 * is not affected: it keeps running on the server, and `getTask(taskId)`
 * reads it later. A `TimeoutError` (and an `Error`), so existing
 * `catch` blocks keep catching it. The message starts as before, then says
 * how to keep waiting (`waitForTask(taskId)` again).
 */
export class TaskTimeoutError extends TimeoutError {
  /** The task waited for. */
  readonly taskId: string;
  /** Its status at the last read (`"queued"`, `"running"`…). */
  readonly lastStatus: string;

  /** `timeoutMs`: the wait, in milliseconds (also `timeout`). */
  constructor(message: string, taskId: string, lastStatus: string, timeoutMs: number) {
    super(message, timeoutMs);
    this.name = 'TaskTimeoutError';
    this.taskId = taskId;
    this.lastStatus = lastStatus;
    Object.setPrototypeOf(this, TaskTimeoutError.prototype);
  }
}

/**
 * Thrown when requested tool is not available
 */
export class ToolNotFoundError extends WauldoError {
  readonly toolName: string;

  constructor(toolName: string) {
    super(`Tool not found: ${toolName}`, -32601);
    this.name = 'ToolNotFoundError';
    this.toolName = toolName;
    Object.setPrototypeOf(this, ToolNotFoundError.prototype);
  }
}
