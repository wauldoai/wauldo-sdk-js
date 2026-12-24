/**
 * Access groups of the person asking on a chat completion and on an agent
 * run: sent as `{"groups": [...]}`, left out when not given, refused before
 * sending when malformed.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentsClient } from '../src/agents.js';
import { ValidationError } from '../src/errors.js';
import { HttpClient } from '../src/http_client.js';

const json = (data: unknown): Response =>
  new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });

const CHAT_REPLY = {
  id: 'c',
  object: 'chat.completion',
  created: 0,
  model: 'm',
  choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
};
const QUEUED = { task_id: 't1', agent_id: 'a1', status: 'queued', created_at: 0 };

describe('access of the person asking on chat and runs', () => {
  const mockFetch = vi.fn<typeof fetch>();
  const sent = (i: number): Record<string, unknown> =>
    JSON.parse(mockFetch.mock.calls[i]![1]?.body as string);

  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch);
    mockFetch.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('test_access_chat_sends_the_groups_of_the_person_asking', async () => {
    mockFetch.mockImplementation(async () => json(CHAT_REPLY));
    const client = new HttpClient({ baseUrl: 'http://test-server:3000', maxRetries: 0 });
    const messages = [{ role: 'user' as const, content: 'q' }];
    await client.chat({ model: 'm', messages, access: ['RH'] });
    await client.chat({ model: 'm', messages, access: [] });
    await client.chat({ model: 'm', messages });
    expect(sent(0).access).toEqual({ groups: ['RH'] });
    expect(sent(1).access).toEqual({ groups: [] });
    expect(sent(2)).not.toHaveProperty('access');
  });

  it('test_chat_sends_the_length_sampling_and_stop_settings', async () => {
    const settings = { temperature: 0.75, top_p: 0.5, max_tokens: 7, stop: ['END'] };
    mockFetch.mockImplementation(async () => json(CHAT_REPLY));
    const client = new HttpClient({ baseUrl: 'http://test-server:3000', maxRetries: 0 });
    const messages = [{ role: 'user' as const, content: 'q' }];
    await client.chat({ model: 'm', messages, ...settings });
    await client.chat({ model: 'm', messages, max_completion_tokens: 7 });
    expect(sent(0)).toMatchObject(settings);
    expect(sent(0)).not.toHaveProperty('max_completion_tokens');
    expect(sent(1).max_completion_tokens).toBe(7);
    expect(sent(1)).not.toHaveProperty('max_tokens');
  });

  it('test_access_chat_refuses_malformed_groups_before_sending', async () => {
    const client = new HttpClient({ baseUrl: 'http://test-server:3000', maxRetries: 0 });
    const messages = [{ role: 'user' as const, content: 'q' }];
    for (const access of ['rh', [''], ['a,b']]) {
      await expect(
        client.chat({ model: 'm', messages, access: access as string[] }),
      ).rejects.toBeInstanceOf(ValidationError);
      const stream = client.chatStream({ model: 'm', messages, access: access as string[] });
      await expect(stream.next()).rejects.toBeInstanceOf(ValidationError);
    }
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('test_access_run_sends_the_groups_of_the_person_asking', async () => {
    mockFetch.mockImplementation(async () => json(QUEUED));
    const agents = new AgentsClient({ baseUrl: 'http://test-server:3000' });
    await agents.run('a1', 'hi', undefined, undefined, { access: ['RH', 'Sales'] });
    await agents.run('a1', 'hi');
    expect(sent(0).access).toEqual({ groups: ['RH', 'Sales'] });
    expect(sent(1)).not.toHaveProperty('access');
    await expect(
      agents.run('a1', 'hi', undefined, undefined, { access: 'rh' as unknown as string[] }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});
