/**
 * Tests for MockHttpClient completeness and Conversation helper
 */

import { describe, expect, it } from 'vitest';
import { MockHttpClient } from '../src/mock_client.js';

describe('MockHttpClient', () => {
  it('ragQuery() checks documentIds as the client does', async () => {
    const mock = new MockHttpClient();
    await expect(mock.ragQuery('q', 5, { documentIds: [] })).rejects.toThrow('documentIds');
    await expect(mock.ragQuery('q', 5, { documentIds: ['t::a'] })).resolves.toBeDefined();
    await expect(
      mock.ragQuery('q', 5, { messages: [{ role: 'bot', content: 'hi' }] as never }),
    ).rejects.toThrow('messages');
  });

  it('has conversation() method', () => {
    const mock = new MockHttpClient();
    const conv = mock.conversation({ system: 'You are helpful' });
    expect(conv).toBeDefined();
  });

  it('has ragAsk() method', async () => {
    const mock = new MockHttpClient();
    const result = await mock.ragAsk('question', 'some text');
    expect(typeof result).toBe('string');
  });

  it('ragAsk records calls', async () => {
    const mock = new MockHttpClient();
    await mock.ragAsk('q', 'text', 'source');
    const methods = mock.calls.map(c => c.method);
    expect(methods).toContain('ragAsk');
    expect(methods).toContain('ragUpload');
    expect(methods).toContain('ragQuery');
  });

  it('conversation records call', () => {
    const mock = new MockHttpClient();
    mock.conversation({ system: 'test' });
    expect(mock.calls[0]?.method).toBe('conversation');
  });

  it('all core methods exist', () => {
    const mock = new MockHttpClient();
    expect(typeof mock.listModels).toBe('function');
    expect(typeof mock.chat).toBe('function');
    expect(typeof mock.chatSimple).toBe('function');
    expect(typeof mock.chatStream).toBe('function');
    expect(typeof mock.embeddings).toBe('function');
    expect(typeof mock.ragUpload).toBe('function');
    expect(typeof mock.ragQuery).toBe('function');
    expect(typeof mock.orchestrate).toBe('function');
    expect(typeof mock.orchestrateParallel).toBe('function');
    expect(typeof mock.conversation).toBe('function');
    expect(typeof mock.ragAsk).toBe('function');
  });

  it('mock created timestamp is deterministic', async () => {
    const mock = new MockHttpClient();
    const models = await mock.listModels();
    expect(models.data[0]?.created).toBe(0);
  });

  it('conversation.say() appends user and assistant to history', async () => {
    const mock = new MockHttpClient();
    const conv = mock.conversation({ system: 'You are helpful' });
    const reply = await conv.say('Hello');
    expect(typeof reply).toBe('string');
    const history = conv.getHistory();
    expect(history).toHaveLength(3); // system + user + assistant
    expect(history[0]?.role).toBe('system');
    expect(history[1]?.role).toBe('user');
    expect(history[2]?.role).toBe('assistant');
  });

  it('conversation.clear() preserves system prompt', async () => {
    const mock = new MockHttpClient();
    const conv = mock.conversation({ system: 'Be concise' });
    await conv.say('Hello');
    expect(conv.getHistory()).toHaveLength(3);
    conv.clear();
    const history = conv.getHistory();
    expect(history).toHaveLength(1);
    expect(history[0]?.role).toBe('system');
    expect(history[0]?.content).toBe('Be concise');
  });

  it('conversation.clear() without system resets to empty', () => {
    const mock = new MockHttpClient();
    const conv = mock.conversation();
    conv.clear();
    expect(conv.getHistory()).toHaveLength(0);
  });

  it('factCheck returns a relevance block when query is provided', async () => {
    const mock = new MockHttpClient();
    const onTopic = await mock.factCheck(
      'Rust was released in 2010.',
      'Rust was released in 2010.',
      'lexical',
      { query: 'When was Rust released?' },
    );
    expect(onTopic.relevance).toBeDefined();
    expect(['relevant', 'partial', 'off_topic']).toContain(onTopic.relevance?.verdict);

    const noQuery = await mock.factCheck('claim', 'claim');
    expect(noQuery.relevance).toBeUndefined();
  });
});
