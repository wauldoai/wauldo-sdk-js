/**
 * `orchestrateParallel` reads the SSE stream of /v1/orchestrator/parallel.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpClient } from '../src/http_client.js';
import { readFinalTransition } from '../src/sse_parser.js';

function event(state: string, condition = '', rawOutput = '', success = true): string {
  return JSON.stringify({
    state_name: state, to_state: null, condition, raw_output: rawOutput,
    validation_notes: [], timestamp: 1, success, retry_count: 0,
  });
}

/** An SSE body delivered in chunks of `size` bytes. */
function sseBody(events: string[], size = 7): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(events.map((e) => `data: ${e}\n\n`).join('') + ': keep-alive\n\n');
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(offset, offset + size));
      offset += size;
    },
  });
}

describe('orchestrateParallel', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns the output of the Done event, multi-byte characters intact', async () => {
    const body = sseBody([event('CacheCheck', 'checking'), event('Done', 'complete', 'café 😀')], 3);
    expect(await readFinalTransition(body)).toBe('café 😀');
  });

  it('throws on the Error event', async () => {
    const body = sseBody([event('Error', 'failed', 'all providers failed', false)]);
    await expect(readFinalTransition(body)).rejects.toThrow('all providers failed');
  });

  it('throws when the stream ends before its result', async () => {
    const body = sseBody([event('CacheCheck', 'checking'), 'not json']);
    await expect(readFinalTransition(body)).rejects.toThrow('ended before');
  });

  it('posts the prompt and returns final_output', async () => {
    const fetchMock = vi.fn(async () => new Response(sseBody([event('Done', 'ok', 'answer')]), {
      status: 200, headers: { 'content-type': 'text/event-stream' },
    }));
    vi.stubGlobal('fetch', fetchMock);
    const client = new HttpClient({ baseUrl: 'http://localhost:3000', apiKey: 'tig_live_test' });

    const result = await client.orchestrateParallel('Review this');

    expect(result).toEqual({ final_output: 'answer' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://localhost:3000/v1/orchestrator/parallel');
    expect(JSON.parse(init.body as string)).toEqual({ prompt: 'Review this' });
  });
});
