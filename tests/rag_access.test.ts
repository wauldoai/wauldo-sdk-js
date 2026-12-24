/**
 * Access groups: `accessGroups` of the uploads, `access` of `ragQuery` and
 * `setDocumentAccess`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpClient } from '../src/http_client.js';
import { MockHttpClient } from '../src/mock_client.js';
import { checkAccess, checkAccessGroups } from '../src/rag_access.js';

const json = (data: unknown): Response =>
  new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });

describe('access groups', () => {
  const mockFetch = vi.fn<typeof fetch>();
  let client: HttpClient;

  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch);
    mockFetch.mockReset();
    client = new HttpClient({ baseUrl: 'http://test-server:3000', maxRetries: 0 });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('test_rag_access_uploads_send_the_groups_with_the_tags', async () => {
    mockFetch
      .mockResolvedValueOnce(json({ document_id: 'd', chunks_count: 1 }))
      .mockResolvedValueOnce(json({ document_id: 'd', chunks_count: 1 }));
    await client.ragUpload('text', undefined, { tags: ['rh'], accessGroups: ['RH', 'direction'] });
    const sent = JSON.parse(mockFetch.mock.calls[0]![1]?.body as string);
    expect(sent.metadata).toEqual({ tags: ['rh'], access_groups: ['RH', 'direction'] });
    await client.uploadFile(new TextEncoder().encode('hello'), {
      filename: 'n.txt', accessGroups: ['RH', 'direction'],
    });
    const form = mockFetch.mock.calls[1]![1]?.body as FormData;
    expect(form.get('access_groups')).toBe('RH,direction');
    expect(form.get('tags')).toBeNull();
    // The fields travel before the file.
    expect([...form.keys()]).toEqual(['access_groups', 'file']);
  });

  it('test_rag_access_upload_without_groups_sends_no_metadata', async () => {
    mockFetch.mockResolvedValueOnce(json({ document_id: 'd', chunks_count: 1 }));
    await client.ragUpload('text', undefined, { accessGroups: [] });
    const sent = JSON.parse(mockFetch.mock.calls[0]![1]?.body as string);
    expect(sent).not.toHaveProperty('metadata');
  });

  it('test_rag_access_query_sends_the_reader_groups_even_empty', async () => {
    mockFetch
      .mockResolvedValueOnce(json({ answer: 'a', sources: [] }))
      .mockResolvedValueOnce(json({ answer: 'a', sources: [] }));
    await client.ragQuery('q', 5, { access: ['rh'] });
    expect(JSON.parse(mockFetch.mock.calls[0]![1]?.body as string).access).toEqual({ groups: ['rh'] });
    // [] is a person in no group, not "every document": it must be sent.
    await client.ragQuery('q', 5, { access: [] });
    expect(JSON.parse(mockFetch.mock.calls[1]![1]?.body as string).access).toEqual({ groups: [] });
  });

  it('test_rag_access_set_document_access_puts_to_the_escaped_id', async () => {
    mockFetch.mockResolvedValueOnce(json({ document_id: 'a/b', access_groups: ['rh'], trace_id: 't' }));
    const result = await client.setDocumentAccess('a/b', ['RH']);
    const [url, init] = mockFetch.mock.calls[0]!;
    expect(String(url)).toBe('http://test-server:3000/v1/documents/a%2Fb/access');
    expect(init?.method).toBe('PUT');
    expect(JSON.parse(init?.body as string)).toEqual({ groups: ['RH'] });
    expect(result.access_groups).toEqual(['rh']);
  });

  it('test_rag_access_bad_groups_are_refused_before_sending', async () => {
    const tooMany = Array.from({ length: 21 }, (_, i) => `g${i}`);
    const bad: unknown[] = ['rh', [''], ['a,b'], ['x'.repeat(129)], tooMany, [3]];
    for (const groups of bad) {
      await expect(client.ragUpload('t', undefined, { accessGroups: groups as string[] }))
        .rejects.toThrow('accessGroups');
      await expect(client.setDocumentAccess('d', groups as string[])).rejects.toThrow('accessGroups');
      await expect(new MockHttpClient().setDocumentAccess('d', groups as string[]))
        .rejects.toThrow('accessGroups');
    }
    await expect(client.ragQuery('q', 5, { access: ['a,b'] })).rejects.toThrow('access');
    await expect(new MockHttpClient().ragQuery('q', 5, { access: 'rh' as unknown as string[] }))
      .rejects.toThrow('access');
    await expect(client.setDocumentAccess(' ', ['rh'])).rejects.toThrow('documentId');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('test_rag_access_limits_count_groups_as_the_server_folds_them', () => {
    // 21 spellings of 20 groups: "RH" and " rh " are one.
    const groups = [...Array.from({ length: 20 }, (_, i) => `g${i}`), ' G0 '];
    expect(checkAccessGroups(groups)).toEqual(groups);
    // 128 accented letters, decomposed: 256 code points, 128 once composed.
    expect(checkAccessGroups(['e\u0301'.repeat(128)])).toHaveLength(1);
    expect(checkAccess(Array.from({ length: 100 }, (_, i) => `g${i}`)).groups).toHaveLength(100);
    expect(() => checkAccess(Array.from({ length: 101 }, (_, i) => `g${i}`))).toThrow('100');
  });

  it('test_rag_access_mock_folds_and_sorts_like_the_server', async () => {
    const mock = new MockHttpClient();
    const result = await mock.setDocumentAccess('d', ['RH', ' direction ', 'rh']);
    expect(result).toEqual({ document_id: 'd', access_groups: ['direction', 'rh'] });
  });
});
