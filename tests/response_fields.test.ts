/**
 * Fields the server sends that the typed responses must hand to the caller.
 *
 * vitest strips the types: it checks the values, and `tsc -p tests`, which
 * `npm test` runs first, checks the types of this file.
 */

import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { AgentsClient } from '../src/agents.js';
import { HttpClient } from '../src/http_client.js';
import type {
  DeployedAgent, DocumentQuality, OrchestratorResponse, RagUploadOptions, RagUploadResponse,
  StateTransition, UploadFileOptions,
} from '../src/index.js';

const UPLOAD = { document_id: 'd', chunks_count: 2 };
const AGENT = { id: 'a', tenant_id: 't', name: 'n', wauldo_toml: '[agent]' };
const TRANSITION = {
  state_name: 'TASK_COMPLETED', to_state: null, condition: 'terminal',
  raw_output: '', timestamp: 1, success: true,
};

function answering(body: unknown, type = 'application/json'): void {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(text, { status: 200, headers: { 'content-type': type } })));
}

describe('response fields', () => {
  afterEach(() => vi.unstubAllGlobals());
  const http = () => new HttpClient({ baseUrl: 'http://x', apiKey: 'k' });
  const agents = () => new AgentsClient({ baseUrl: 'http://x', apiKey: 'k', maxRetries: 0 });

  it('a text upload keeps when and how it was indexed', async () => {
    answering({ ...UPLOAD, indexed_at: '2026-12-23T10:00:00Z', content_type: 'text', trace_id: 't-1' });
    const response = await http().ragUpload('text');
    expect([response.indexed_at, response.content_type, response.trace_id])
      .toEqual(['2026-12-23T10:00:00Z', 'text', 't-1']);
    answering(UPLOAD);
    const older = await http().ragUpload('text');
    expect([older.indexed_at, older.content_type, older.trace_id, older.quality])
      .toEqual([undefined, undefined, undefined, undefined]);
  });

  it('the orchestrator keeps the record of the run', async () => {
    answering({
      final_output: 'o', journal: { state_transitions: [] }, result_reuse_hit: true,
      semantic_cache_hit: false, model_tier: 'standard', prompt_tokens: 7,
    });
    const response = await http().orchestrate('p');
    expect(response.journal).toEqual({ state_transitions: [] });
    expect([response.result_reuse_hit, response.semantic_cache_hit]).toEqual([true, false]);
    expect([response.model_tier, response.prompt_tokens]).toEqual(['standard', 7]);
    answering({ final_output: 'o' });
    const older = await http().orchestrate('p');
    expect([older.journal, older.result_reuse_hit, older.model_tier, older.prompt_tokens])
      .toEqual([undefined, undefined, undefined, undefined]);
  });

  it('an agent keeps its revisions and inline workflow', async () => {
    answering({ ...AGENT, custom_preset_json: '{}', head_rev: 3, active_rev: 2 });
    const agent = await agents().get('a');
    expect([agent.custom_preset_json, agent.head_rev, agent.active_rev]).toEqual(['{}', 3, 2]);
    answering(AGENT);
    const older = await agents().get('a');
    expect([older.custom_preset_json, older.head_rev, older.active_rev])
      .toEqual([undefined, undefined, undefined]);
  });

  it('a transition keeps the model call and the tool calls', async () => {
    const call = { tool: 'calculator', args: { expression: '1+1' }, success: true, duration_ms: 3 };
    const sent = { ...TRANSITION, model: 'm', temperature: 0.2, seed: 7, tool_calls: [call] };
    answering(`data: ${JSON.stringify(sent)}\n\n`, 'text/event-stream');
    for await (const event of agents().streamTask('t1')) {
      expect([event.model, event.temperature, event.seed]).toEqual(['m', 0.2, 7]);
      expect(event.tool_calls).toEqual([call]);
    }
    answering(`data: ${JSON.stringify(TRANSITION)}\n\n`, 'text/event-stream');
    for await (const older of agents().streamTask('t1')) {
      expect([older.model, older.temperature, older.seed, older.tool_calls])
        .toEqual([undefined, undefined, undefined, undefined]);
    }
    expect.assertions(3);
  });

  it('each of them is typed and optional, and a file upload takes no sourceUrl', () => {
    expectTypeOf<Pick<RagUploadResponse, 'indexed_at' | 'content_type' | 'trace_id' | 'quality'>>()
      .toEqualTypeOf<{ indexed_at?: string; content_type?: string; trace_id?: string; quality?: DocumentQuality }>();
    expectTypeOf<Omit<OrchestratorResponse, 'final_output'>>().toEqualTypeOf<{
      journal?: Record<string, unknown>; result_reuse_hit?: boolean; semantic_cache_hit?: boolean;
      model_tier?: string; prompt_tokens?: number;
    }>();
    expectTypeOf<Pick<DeployedAgent, 'custom_preset_json' | 'head_rev' | 'active_rev'>>()
      .toEqualTypeOf<{ custom_preset_json?: string; head_rev?: number; active_rev?: number }>();
    expectTypeOf<Pick<StateTransition, 'model' | 'temperature' | 'seed' | 'tool_calls'>>().toEqualTypeOf<{
      model?: string; temperature?: number; seed?: number; tool_calls?: Record<string, unknown>[];
    }>();
    // The server reads the source of a text only: the option would be ignored.
    expectTypeOf<RagUploadOptions>().toHaveProperty('sourceUrl');
    expectTypeOf<UploadFileOptions>().not.toHaveProperty('sourceUrl');
  });
});
