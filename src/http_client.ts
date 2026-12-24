/**
 * HTTP client for Wauldo REST API (OpenAI-compatible)
 *
 * Uses Node 18+ built-in fetch — zero external dependencies.
 */

import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { Conversation } from './conversation.js';
import { isManagedClientKey } from './auth.js';
import { ServerError, ValidationError, httpErrorFromResponse } from './errors.js';
import type {
  ChatRequest,
  ChatResponse,
  DocumentAccessResponse,
  EmbeddingResponse,
  FactCheckOptions,
  GuardMode,
  GuardResponse,
  HttpClientConfig,
  ModelList,
  OrchestratorResponse,
  RagMessage,
  RagQueryFilters,
  RagQueryResponse,
  RagUploadOptions,
  RagUploadResponse,
  RequestOptions,
  SourceChunk,
  UploadFileOptions,
  UploadFileResponse,
  UsageResponse,
  OrgUsageResponse,
  VerifyCitationResponse,
} from './http_types.js';
import { checkAccess, checkAccessGroups, withReaderAccess } from './rag_access.js';
import { checkFilters, checkTags } from './rag_filters.js';
import { checkMessages } from './rag_messages.js';
import { fetchWithRetry, type RetryConfig } from './retry_fetch.js';
import { parseSSEStream, readFinalTransition } from './sse_parser.js';

/** Validate that a parsed response is non-null before returning it. */
function validateResponse<T>(data: unknown, typeName: string): T {
  if (data === null || data === undefined) {
    throw new ServerError(`Invalid ${typeName}: response is null`, 0);
  }
  return data as T;
}

/**
 * Largest upload the server reads: 10 MB. The limit counts the whole request
 * (the file, its name and the form fields), so the file itself must be a few
 * hundred bytes smaller; `uploadFile` refuses a larger request before sending.
 */
export const MAX_UPLOAD_FILE_BYTES = 10 * 1024 * 1024;

/** Most documents one question may name. */
export const MAX_DOCUMENT_IDS = 100;

/**
 * `documentIds` as sent. An empty list is refused rather than read as "every
 * document": leave it out for that.
 */
export function checkDocumentIds(ids: unknown): string[] {
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
    throw new ValidationError('documentIds must be a list of document ids', 'documentIds');
  }
  if (ids.length === 0) {
    throw new ValidationError('documentIds is empty: leave it out to ask every document', 'documentIds');
  }
  if (ids.length > MAX_DOCUMENT_IDS) {
    throw new ValidationError(
      `documentIds names ${ids.length} documents, at most ${MAX_DOCUMENT_IDS}`, 'documentIds',
    );
  }
  return ids as string[];
}

/** `piiPolicy` as sent: `undefined` when unset, a ValidationError when unknown. */
function checkPiiPolicy(policy: unknown): 'redact' | 'keep' | undefined {
  if (policy === undefined) return undefined;
  if (policy !== 'redact' && policy !== 'keep') {
    throw new ValidationError(`piiPolicy must be "redact" or "keep", got "${String(policy)}"`, 'piiPolicy');
  }
  return policy;
}

/**
 * The file of an upload as a Blob, and its name. An empty file, or one over
 * 10 MB, is refused before it is read or sent.
 */
async function readUploadSource(
  file: string | Blob | Uint8Array | ArrayBuffer, filename?: string,
): Promise<{ data: Blob; name: string }> {
  let data: Blob;
  if (typeof file === 'string') {
    checkUploadSize((await stat(file)).size);
    data = new Blob([await readFile(file)]);
  } else {
    data = file instanceof Blob ? file : new Blob([file]);
  }
  checkUploadSize(data.size);
  const name = filename ?? (typeof file === 'string' ? basename(file) : 'upload');
  return { data, name };
}

/**
 * Refuse a form whose encoded body is over the server's limit. Measured with
 * the runtime's own encoder, the one `fetch` uses to send it.
 */
async function checkUploadBodySize(form: FormData): Promise<void> {
  const size = (await new Response(form).arrayBuffer()).byteLength;
  if (size > MAX_UPLOAD_FILE_BYTES) {
    throw new ValidationError(
      `Upload exceeds the 10 MB limit (${size} > ${MAX_UPLOAD_FILE_BYTES} bytes, file name and form fields included)`,
      'file',
    );
  }
}

/**
 * Refuse a text upload whose JSON body is over the server's limit. The limit
 * counts bytes as sent (UTF-8), not characters: an accented letter takes two
 * bytes, most CJK characters three, an emoji four.
 */
function checkTextUploadSize(body: Record<string, unknown>): void {
  const size = new TextEncoder().encode(JSON.stringify(body)).byteLength;
  if (size > MAX_UPLOAD_FILE_BYTES) {
    throw new ValidationError(
      `Content exceeds the 10 MB limit once encoded (${size} > ${MAX_UPLOAD_FILE_BYTES} bytes as UTF-8)`,
      'content',
    );
  }
}

function checkUploadSize(size: number): void {
  if (size === 0) throw new ValidationError('The file is empty', 'file');
  if (size > MAX_UPLOAD_FILE_BYTES) {
    throw new ValidationError(`File exceeds the 10 MB limit (${size} > ${MAX_UPLOAD_FILE_BYTES} bytes)`, 'file');
  }
}

export class HttpClient {
  private retryConfig: RetryConfig;
  private readonly managedClientKey: boolean;

  constructor(config: HttpClientConfig = {}) {
    const baseUrl = (config.baseUrl ?? 'http://localhost:3000').replace(/\/$/, '');
    this.managedClientKey = isManagedClientKey(config.apiKey);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.apiKey) {
      headers['Authorization'] = `Bearer ${config.apiKey}`;
    }
    if (config.headers) {
      Object.assign(headers, config.headers);
    }
    if (this.managedClientKey) {
      for (const name of Object.keys(headers)) {
        if (name.toLowerCase() === 'x-rapidapi-user') delete headers[name];
      }
    }
    this.retryConfig = {
      baseUrl,
      headers,
      timeoutMs: config.timeoutMs ?? 120_000,
      maxRetries: config.maxRetries ?? 3,
      retryBackoffMs: config.retryBackoffMs ?? 1_000,
      onLog: config.onLog,
      onRequest: config.onRequest,
      onResponse: config.onResponse,
      onError: config.onError,
    };
  }

  // ── OpenAI-compatible endpoints ──────────────────────────────────────

  /** GET /v1/models — List available LLM models */
  async listModels(): Promise<ModelList> {
    const data = await fetchWithRetry<ModelList>(this.retryConfig, 'GET', '/v1/models');
    return validateResponse<ModelList>(data, 'ModelList');
  }

  /**
   * GET /v1/usage — The calling account's requests this month (and today on
   * a no-cost plan). Needs a Wauldo Studio API key (`wld_live_`).
   */
  async getUsage(): Promise<UsageResponse> {
    const data = await fetchWithRetry<UsageResponse>(this.retryConfig, 'GET', '/v1/usage');
    return validateResponse<UsageResponse>(data, 'UsageResponse');
  }

  /**
   * GET /v1/org/usage — This month's requests of each account of an
   * organization. With a member account's Wauldo Studio API key (`wld_live_`),
   * leave `orgId` unset: the server reads that account's organization. The API
   * operator's admin credential passes `orgId` (HTTP 400 without it). Any other
   * credential, or another organization's `orgId`, gets HTTP 403.
   */
  async getOrgUsage(orgId?: string): Promise<OrgUsageResponse> {
    const path =
      orgId === undefined ? '/v1/org/usage' : `/v1/org/usage?org_id=${encodeURIComponent(orgId)}`;
    const data = await fetchWithRetry<OrgUsageResponse>(this.retryConfig, 'GET', path);
    return validateResponse<OrgUsageResponse>(data, 'OrgUsageResponse');
  }

  /**
   * POST /v1/chat/completions — Chat completion (non-streaming).
   *
   * @param request - The chat request (model, messages, temperature, etc.)
   * @param options - Optional per-request overrides (e.g. timeoutMs)
   * @returns The full chat completion response
   *
   * @example
   * ```typescript
   * const resp = await client.chat({
   *   model: 'gemma4:12b',
   *   messages: [{ role: 'user', content: 'Hello' }],
   * });
   * console.log(resp.choices[0]?.message?.content);
   * ```
   */
  async chat(request: ChatRequest, options?: RequestOptions): Promise<ChatResponse> {
    const data = await fetchWithRetry<ChatResponse>(
      this.retryConfig,
      'POST',
      '/v1/chat/completions',
      { ...withReaderAccess(request), stream: false },
      options?.timeoutMs,
    );
    return validateResponse<ChatResponse>(data, 'ChatResponse');
  }

  /** Convenience: single message chat, returns content string */
  async chatSimple(model: string, message: string): Promise<string> {
    const resp = await this.chat({
      model,
      messages: [{ role: 'user', content: message }],
    });
    return resp.choices[0]?.message?.content ?? '';
  }

  /** POST /v1/chat/completions — SSE streaming, yields content chunks */
  async *chatStream(request: ChatRequest, options?: RequestOptions): AsyncGenerator<string> {
    const cfg = this.retryConfig;
    const effectiveTimeout = options?.timeoutMs ?? cfg.timeoutMs;
    // Checked before the request is counted as sent.
    const body = JSON.stringify({ ...withReaderAccess(request), stream: true });
    cfg.onRequest?.('POST', '/v1/chat/completions');
    const start = Date.now();
    let resp: Response;
    try {
      resp = await fetch(`${cfg.baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: { ...cfg.headers },
        body,
        signal: AbortSignal.timeout(effectiveTimeout),
        redirect: 'manual', // never sends the credentials to a redirect target
      });
    } catch (err) {
      if (err instanceof Error) cfg.onError?.(err);
      throw err;
    }
    if (!resp.ok) {
      const body = await resp.text();
      const err = httpErrorFromResponse(resp, body);
      cfg.onError?.(err);
      throw err;
    }
    cfg.onResponse?.(resp.status, Date.now() - start);
    if (!resp.body) throw new ServerError('No response body for streaming', 0);
    yield* parseSSEStream(resp.body);
  }

  /** POST /v1/embeddings — Generate text embeddings */
  async embeddings(input: string | string[], model: string): Promise<EmbeddingResponse> {
    if (this.managedClientKey) {
      throw new ServerError('POST /v1/embeddings is not available to managed client keys', 403);
    }
    const data = await fetchWithRetry<EmbeddingResponse>(
      this.retryConfig, 'POST', '/v1/embeddings', { input, model },
    );
    return validateResponse<EmbeddingResponse>(data, 'EmbeddingResponse');
  }

  // ── RAG endpoints ────────────────────────────────────────────────────

  /**
   * POST /v1/upload — Upload document for RAG indexing.
   *
   * @param content - The document text to index. The 10 MB limit counts the
   *   request as sent (UTF-8 bytes, file name included): a larger one is
   *   refused with `ValidationError` before sending.
   * @param filename - Optional filename for the document
   * @param options - Optional per-request overrides (e.g. timeoutMs) and
   *   `piiPolicy` (`redact` — the server default — or `keep`), `tags` (to
   *   find the document by with `filters.tags` of `ragQuery`),
   *   `accessGroups` (the groups allowed to read it, see `access` of `ragQuery`)
   *   and `sourceUrl` (where the text comes from: its passages are cited under it)
   * @returns Upload confirmation with document_id and chunks_count
   */
  async ragUpload(
    content: string, filename?: string, options?: RagUploadOptions,
  ): Promise<RagUploadResponse> {
    const body: Record<string, unknown> = { content };
    if (filename) body['filename'] = filename;
    const piiPolicy = checkPiiPolicy(options?.piiPolicy);
    if (piiPolicy !== undefined) body['pii_policy'] = piiPolicy;
    const metadata: Record<string, unknown> = {};
    const tags = options?.tags != null ? checkTags(options.tags) : [];
    if (tags.length) metadata['tags'] = tags;
    const groups = options?.accessGroups != null ? checkAccessGroups(options.accessGroups) : [];
    if (groups.length) metadata['access_groups'] = groups;
    if (options?.sourceUrl?.trim()) metadata['source_url'] = options.sourceUrl;
    if (Object.keys(metadata).length) body['metadata'] = metadata;
    checkTextUploadSize(body);
    const data = await fetchWithRetry<RagUploadResponse>(
      this.retryConfig, 'POST', '/v1/upload', body, options?.timeoutMs,
    );
    return validateResponse<RagUploadResponse>(data, 'RagUploadResponse');
  }

  /**
   * POST /v1/upload-file — Upload a file (PDF, DOCX, XLSX/XLS, PPTX, image, text) for RAG
   * indexing; the server extracts its text. 10 MB at most for the whole
   * request (file, name and fields): a larger one is refused before sending.
   *
   * @param file - A path to read (Node), or the file's bytes
   * @param options - `title`, `piiPolicy` (`redact` — the server default — or
   *   `keep`), `tags`, `accessGroups` (as for `ragUpload`), `filename` (the
   *   server reads the type from its extension) and `timeoutMs`
   * @returns document_id, chunks_count, content_type and the extraction quality
   */
  async uploadFile(
    file: string | Blob | Uint8Array | ArrayBuffer, options?: UploadFileOptions,
  ): Promise<UploadFileResponse> {
    const piiPolicy = checkPiiPolicy(options?.piiPolicy);
    const tags = options?.tags != null ? checkTags(options.tags) : [];
    const groups = options?.accessGroups != null ? checkAccessGroups(options.accessGroups) : [];
    const { data, name } = await readUploadSource(file, options?.filename);
    // Text fields first: the access groups travel before the file.
    const form = new FormData();
    if (options?.title) form.append('title', options.title);
    if (piiPolicy !== undefined) form.append('pii_policy', piiPolicy);
    if (tags.length) form.append('tags', tags.join(','));
    if (groups.length) form.append('access_groups', groups.join(','));
    form.append('file', data, name);
    await checkUploadBodySize(form);
    const resp = await fetchWithRetry<UploadFileResponse>(
      this.retryConfig, 'POST', '/v1/upload-file', form, options?.timeoutMs,
    );
    return validateResponse<UploadFileResponse>(resp, 'UploadFileResponse');
  }

  /**
   * POST /v1/query — Query RAG knowledge base.
   *
   * `topK` is an upper limit on the sources an answer uses: a value above 10
   * counts as 10. Often fewer are used; a question about several subjects, or
   * a summary of a whole document, can use more.
   *
   * `documentIds` asks only these documents (the ids `ragUpload` and
   * `uploadFile` return, at most 100); unset, every document is. The answer's
   * `audit.document_ids` echoes them: a server that predates the filter
   * echoes nothing and searched every document.
   *
   * `messages` is the conversation before `query`, oldest first (at most 20,
   * 4,000 characters each), when `query` is a follow-up: the server rewrites
   * it to stand alone, then searches and answers that rewrite, and
   * `audit.standalone_query` shows it.
   *
   * `filters` asks only the documents that carry one of `tags` (as given at
   * upload) or were first indexed in `[indexed_from, indexed_before)`; with
   * `documentIds`, the documents named that also match. The answer's
   * `audit.documents_matched` says how many were searched.
   *
   * `access` is the groups of the person asking (at most 100): the question
   * reads only the documents without `accessGroups` and those allowing one of
   * these; `[]` is a person in no group. Unset, every document is read (your
   * own view, as the key holder).
   *
   * `debug` asks the server for debug details. The hosted API ignores it, and
   * this SDK does not type `debug_info`; the retrieval funnel is in `audit`
   * (`candidates_found`, `candidates_after_tenant`, `candidates_after_score`).
   */
  async ragQuery(
    query: string,
    topK = 5,
    options?: {
      debug?: boolean; qualityMode?: string; documentIds?: string[]; messages?: RagMessage[];
      filters?: RagQueryFilters; access?: string[];
    },
  ): Promise<RagQueryResponse> {
    const body: Record<string, unknown> = { query, top_k: topK };
    if (options?.debug) body.debug = true;
    if (options?.qualityMode) body.quality_mode = options.qualityMode;
    if (options?.documentIds !== undefined) body.document_ids = checkDocumentIds(options.documentIds);
    if (options?.messages !== undefined) {
      const messages = checkMessages(options.messages);
      if (messages.length) body.messages = messages;
    }
    if (options?.filters !== undefined) body.filters = checkFilters(options.filters);
    if (options?.access !== undefined) body.access = checkAccess(options.access);
    const data = await fetchWithRetry<RagQueryResponse>(
      this.retryConfig, 'POST', '/v1/query', body,
    );
    return validateResponse<RagQueryResponse>(data, 'RagQueryResponse');
  }

  /**
   * PUT /v1/documents/:id/access — Replace the groups allowed to read a
   * document (live or in the trash).
   *
   * @param documentId - The id an upload returned
   * @param groups - At most 20 groups, of 128 characters, without a comma;
   *   `[]` opens the document to every question. Compared in lower case with
   *   spaces collapsed.
   * @returns The groups now allowed, sorted and normalised
   */
  async setDocumentAccess(
    documentId: string, groups: string[], options?: RequestOptions,
  ): Promise<DocumentAccessResponse> {
    if (typeof documentId !== 'string' || !documentId.trim()) {
      throw new ValidationError('documentId cannot be empty', 'documentId');
    }
    const body = { groups: checkAccessGroups(groups) };
    const data = await fetchWithRetry<DocumentAccessResponse>(
      this.retryConfig, 'PUT', `/v1/documents/${encodeURIComponent(documentId)}/access`, body,
      options?.timeoutMs,
    );
    return validateResponse<DocumentAccessResponse>(data, 'DocumentAccessResponse');
  }

  // ── Conversation & RAG helpers ────────────────────────────────────────

  /**
   * Create a stateful conversation that tracks message history automatically.
   *
   * @param options - Optional system prompt and model name
   * @returns A Conversation instance bound to this client
   *
   * @example
   * ```typescript
   * const conv = client.conversation({ system: 'You are a TypeScript expert' });
   * const reply = await conv.say('What are generics?');
   * ```
   */
  conversation(options?: { system?: string; model?: string }): Conversation {
    return new Conversation(this, options);
  }

  /**
   * Upload text to RAG, then query it — one-shot Q&A over a document.
   *
   * @param question - The question to ask about the document
   * @param text - The document text to index and query
   * @param source - Optional source name (defaults to 'document')
   * @returns The answer string
   */
  async ragAsk(question: string, text: string, source = 'document'): Promise<string> {
    await this.ragUpload(text, source);
    const result = await this.ragQuery(question, 3);
    return result.answer ?? JSON.stringify(result.sources);
  }

  // ── Guard (Fact-Check) ─────────────────────────────────────────────

  /**
   * POST /v1/fact-check — Verify text claims against source context.
   *
   * Guard is a hallucination firewall: checks whether LLM output is supported
   * by source documents, and flags the claims the sources do not support.
   *
   * @param text - The LLM-generated text to verify (the server rejects more than 64 KB with 400)
   * @param sourceContext - The ground-truth source document(s) (the server rejects more than 1 MiB with 400)
   * @param mode - "lexical" (default, fastest: accepts a claim on its wording; a meaning check can still reject it), "hybrid" or "semantic" (also accept on meaning)
   * @param options - Optional per-request overrides
   *
   * @example
   * ```typescript
   * const result = await client.guard(
   *   'Returns accepted within 60 days',
   *   'Our return policy: 14 days.',
   * );
   * if (result.action === 'block') {
   *   console.log('Hallucination caught:', result.claims[0]?.reason);
   * }
   * ```
   */
  async factCheck(
    text: string,
    sourceContext: string,
    mode: GuardMode = 'lexical',
    options?: FactCheckOptions,
  ): Promise<GuardResponse> {
    if (!text) throw new ValidationError('text cannot be empty', 'text');
    if (!sourceContext) {
      throw new ValidationError('source_context is required for verification', 'source_context');
    }
    if (options?.relevanceMode !== undefined && options?.query === undefined) {
      throw new ValidationError('relevanceMode requires query to be provided', 'relevanceMode');
    }
    const body: Record<string, unknown> = { text, source_context: sourceContext, mode };
    if (options?.query !== undefined) {
      body.query = options.query;
    }
    if (options?.relevanceMode !== undefined) {
      body.relevance_mode = options.relevanceMode;
    }
    const data = await fetchWithRetry<GuardResponse>(
      this.retryConfig,
      'POST',
      '/v1/fact-check',
      body,
      options?.timeoutMs,
    );
    return validateResponse<GuardResponse>(data, 'GuardResponse');
  }

  /** Deprecated alias for {@link HttpClient.factCheck}, kept for back-compat. */
  async guard(
    text: string,
    sourceContext: string,
    mode: GuardMode = 'lexical',
    options?: FactCheckOptions,
  ): Promise<GuardResponse> {
    return this.factCheck(text, sourceContext, mode, options);
  }

  /**
   * POST /v1/verify — Validate inline citations against sources.
   *
   * @param text - The AI-generated text (with or without citations).
   * @param sources - Source chunks to validate citations against.
   * @param threshold - Minimum citation ratio (0.0-1.0).
   */
  async verifyCitation(
    text: string,
    sources?: SourceChunk[],
    threshold?: number,
    options?: RequestOptions,
  ): Promise<VerifyCitationResponse> {
    const body: Record<string, unknown> = { text };
    if (sources !== undefined) {
      body.sources = sources;
    }
    if (threshold !== undefined) {
      body.threshold = threshold;
    }
    const data = await fetchWithRetry<VerifyCitationResponse>(
      this.retryConfig,
      'POST',
      '/v1/verify',
      body,
      options?.timeoutMs,
    );
    return validateResponse<VerifyCitationResponse>(data, 'VerifyCitationResponse');
  }

  // ── Orchestrator endpoints ───────────────────────────────────────────

  /** POST /v1/orchestrator/execute — Route to best specialist agent */
  async orchestrate(prompt: string): Promise<OrchestratorResponse> {
    const data = await fetchWithRetry<OrchestratorResponse>(
      this.retryConfig, 'POST', '/v1/orchestrator/execute', { prompt },
    );
    return validateResponse<OrchestratorResponse>(data, 'OrchestratorResponse');
  }

  /**
   * POST /v1/orchestrator/parallel — Run all 4 specialists in parallel.
   *
   * The route answers a stream of state transitions (SSE): this reads it to
   * its terminal event and returns the run's output. Throws `ServerError`
   * when the run fails or the stream is cut before its result.
   *
   * The whole stream is bounded by `options.timeoutMs`, else by the client's
   * `timeoutMs` or 5 minutes, whichever is longer: four specialists and their
   * synthesis can take longer than an ordinary request.
   */
  async orchestrateParallel(prompt: string, options?: RequestOptions): Promise<OrchestratorResponse> {
    const cfg = this.retryConfig;
    const effectiveTimeout = options?.timeoutMs ?? Math.max(cfg.timeoutMs, 300_000);
    cfg.onRequest?.('POST', '/v1/orchestrator/parallel');
    const start = Date.now();
    let resp: Response;
    try {
      resp = await fetch(`${cfg.baseUrl}/v1/orchestrator/parallel`, {
        method: 'POST',
        headers: { ...cfg.headers },
        body: JSON.stringify({ prompt }),
        signal: AbortSignal.timeout(effectiveTimeout),
        redirect: 'manual', // never sends the credentials to a redirect target
      });
    } catch (err) {
      if (err instanceof Error) cfg.onError?.(err);
      throw err;
    }
    if (!resp.ok) {
      const body = await resp.text();
      const err = httpErrorFromResponse(resp, body);
      cfg.onError?.(err);
      throw err;
    }
    cfg.onResponse?.(resp.status, Date.now() - start);
    if (!resp.body) throw new ServerError('No response body for streaming', 0);
    return { final_output: await readFinalTransition(resp.body) };
  }
}
