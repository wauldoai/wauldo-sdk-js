/**
 * HTTP API types for OpenAI-compatible endpoints
 */

// ── Chat Completions ────────────────────────────────────────────────────

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content?: string;
  name?: string;
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
  top_p?: number;
  stop?: string[];
}

export interface ChatUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

export interface ChatChoice {
  index: number;
  message: ChatMessage;
  finish_reason: string | null;
}

export interface ChatResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: ChatChoice[];
  usage: ChatUsage;
}

/** Get the text content of the first choice, or empty string */
export function chatContent(response: ChatResponse): string {
  return response.choices[0]?.message?.content ?? '';
}

// ── Models ──────────────────────────────────────────────────────────────

export interface ModelInfo {
  id: string;
  object: string;
  created: number;
  owned_by: string;
}

export interface ModelList {
  object: string;
  data: ModelInfo[];
}

// ── Usage ───────────────────────────────────────────────────────────────

/**
 * Response from GET /v1/usage: the calling account's usage, for a Wauldo
 * Studio API key (`wld_live_`) only. `limit` and `remaining` are `null` on an
 * unmetered plan; the `daily_*` fields are set on the no-cost plans, whose
 * requests are also capped per UTC day.
 */
export interface UsageResponse {
  plan: string;
  period_start: string;
  period_end: string;
  used: number;
  limit: number | null;
  remaining: number | null;
  daily_used: number;
  daily_limit: number | null;
  daily_remaining: number | null;
  daily_reset_at: string;
}

/** One member account's requests this month (the counter its quota is enforced on). */
export interface OrgAccountUsage {
  account_id: string;
  used: number;
}

/**
 * Response from GET /v1/org/usage: this month's requests of each account of an
 * organization. `tier` is the organization's label, not its accounts' plans.
 */
export interface OrgUsageResponse {
  org_id: string;
  org_name: string;
  tier: string;
  period_start: string;
  period_end: string;
  total_used: number;
  accounts: OrgAccountUsage[];
}

// ── Embeddings ──────────────────────────────────────────────────────────

export interface EmbeddingData {
  embedding: number[];
  index: number;
}

export interface EmbeddingUsage {
  prompt_tokens: number;
  total_tokens: number;
}

export interface EmbeddingResponse {
  data: EmbeddingData[];
  model: string;
  usage: EmbeddingUsage;
}

// ── RAG ─────────────────────────────────────────────────────────────────

export interface RagUploadResponse {
  document_id: string;
  chunks_count: number;
}

/**
 * Quality of the text extracted from an uploaded file (absent for images).
 * Two separate readings: `issues` names extraction defects found in the text,
 * while `score` and the measurements under it describe the shape of the text,
 * not how faithful the extraction is.
 */
export interface DocumentQuality {
  /**
   * Shape of the text, 0-1 (line density, line length, words per line,
   * paragraphs). Not a measure of extraction fidelity: a clean CSV or a short
   * note scores low, a damaged text can score high.
   */
  score: number;
  /**
   * `low` when `issues` names a defect, `high` otherwise. A server that
   * predates `issues` cut it from `score` and may also send `medium`.
   */
  label: string;
  word_count: number;
  line_density: number;
  avg_line_length: number;
  paragraph_count: number;
  /**
   * Extraction defects found in the text: `fragmented` (words broken into
   * single letters), `garbled` (characters lost or misread). `[]` means none
   * of these was found, not that the extraction is faithful. Absent (an older
   * server, or a score recorded before defects were named) means unknown,
   * never "no defect".
   */
  issues?: string[];
}

/** Response of `uploadFile` (POST /v1/upload-file). */
export interface UploadFileResponse {
  document_id: string;
  chunks_count: number;
  indexed_at?: string;
  /** `text`, `image`, `pdf` or `docx`. */
  content_type?: string;
  trace_id?: string;
  quality?: DocumentQuality;
}

export interface RagSource {
  document_id: string;
  content: string;
  score: number;
  chunk_id?: string;
  metadata?: Record<string, unknown>;
}

/** Audit trail for RAG responses — verification and accountability */
export interface RagAuditInfo {
  confidence: number;
  retrieval_path: string;
  sources_evaluated: number;
  sources_used: number;
  best_score: number;
  grounded: boolean;
  confidence_label: string;
  model: string;
  latency_ms: number;
  /** Retrieval funnel diagnostics (v1.6.5+) */
  candidates_found?: number;
  candidates_after_tenant?: number;
  candidates_after_score?: number;
  query_type?: string;
  /**
   * The documents the question was asked of (`documentIds`); absent when
   * every document was, or when the server predates the filter.
   */
  document_ids?: string[];
}

export interface RagQueryResponse {
  answer: string;
  sources: RagSource[];
  /** Full audit trail — always present on v1.6.5+ servers */
  audit?: RagAuditInfo;
  // Legacy flat fields (servers < v1.6.5)
  confidence?: number;
  grounded?: boolean;
}

// ── Guard (Fact-Check) ──────────────────────────────────────────────────

/** A single verified claim from the Guard response */
export interface GuardClaim {
  text: string;
  claim_type?: string;
  supported: boolean;
  confidence: number;
  confidence_label?: string;
  verdict: string;
  action: string;
  reason?: string | null;
  evidence?: string | null;
}

/**
 * Relevance of the answer to the user query — decoupled from factuality.
 *
 * A response can be fully verified against sources AND off-topic for the
 * question asked. This block never influences `verdict` / `confidence`.
 */
export interface RelevanceResult {
  /**
   * Raw cosine similarity between query and text embeddings (0.0-1.0).
   * Model-specific scale — interpret through `verdict`, not absolute value.
   */
  score: number;
  /** relevant | partial | off_topic */
  verdict: string;
  /** Explanation (only populated by future judge modes) */
  rationale?: string | null;
}

/** Response from POST /v1/fact-check — the Guard verification API */
export interface GuardResponse {
  verdict: string;
  action: string;
  hallucination_rate: number;
  mode: string;
  total_claims: number;
  supported_claims: number;
  confidence: number;
  claims: GuardClaim[];
  mode_warning?: string;
  /** Only present when `query` was provided AND computable. Decoupled from the factual verdict. */
  relevance?: RelevanceResult;
  /** Why relevance could not be computed. Never set when `relevance` is present. */
  relevance_warning?: string;
  processing_time_ms?: number;
}

/** Check if a GuardResponse allows the content through */
export function guardIsSafe(response: GuardResponse): boolean {
  return response.verdict === 'verified';
}

/** Check if a GuardResponse blocks the content */
export function guardIsBlocked(response: GuardResponse): boolean {
  return response.action === 'block';
}

/** Guard verification modes */
export type GuardMode = 'lexical' | 'hybrid' | 'semantic';

// ── Citation verification (POST /v1/verify) ──────────────────────────────

/** A source chunk to validate citations against */
export interface SourceChunk {
  name: string;
  content: string;
}

/** One citation validation result */
export interface CitationDetail {
  citation: string;
  source_name: string;
  is_valid: boolean;
}

/** Response from POST /v1/verify — citation validation */
export interface VerifyCitationResponse {
  citation_ratio: number;
  has_sufficient_citations: boolean;
  sentence_count: number;
  citation_count: number;
  uncited_sentences: string[];
  citations?: CitationDetail[];
  phantom_count?: number;
  processing_time_ms?: number;
}

// ── Orchestrator ────────────────────────────────────────────────────────

export interface OrchestratorResponse {
  final_output: string;
}

// ── Chat Client Interface ───────────────────────────────────────────────

/** Minimal interface required by Conversation — implemented by both HttpClient and MockHttpClient */
export interface ChatClientLike {
  chat(request: ChatRequest, options?: RequestOptions): Promise<ChatResponse>;
}

// ── Client Config ───────────────────────────────────────────────────────

/** Log levels emitted by HttpClient */
export type LogLevel = 'debug' | 'warn' | 'error';

export interface HttpClientConfig {
  baseUrl?: string;
  apiKey?: string;
  /** Extra headers added to every request (e.g. X-RapidAPI-Key) */
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxRetries?: number;
  retryBackoffMs?: number;
  /** Optional callback invoked on request lifecycle events */
  onLog?: (level: LogLevel, message: string) => void;
  /** Called before each HTTP request is sent */
  onRequest?: (method: string, path: string) => void;
  /** Called after each successful HTTP response */
  onResponse?: (status: number, durationMs: number) => void;
  /** Called when an HTTP request fails (after all retries exhausted) */
  onError?: (error: Error) => void;
}

/** Options that can be passed per-request to override defaults */
export interface RequestOptions {
  /** Override the default timeout for this specific request (milliseconds) */
  timeoutMs?: number;
}

/**
 * What happens to personal data (emails, phone numbers…) in an upload:
 * `redact` replaces it with placeholders, `keep` stores your text as sent.
 */
export type PiiPolicy = 'redact' | 'keep';

/** Options for `ragUpload` — transport options plus the PII policy */
export interface RagUploadOptions extends RequestOptions {
  /** Default: the server's, `redact`. Use `keep` for contact details your answers must quote. */
  piiPolicy?: PiiPolicy;
}

/** Options for `uploadFile` — transport options, title and PII policy */
export interface UploadFileOptions extends RagUploadOptions {
  /** Document title stored with its passages. */
  title?: string;
  /**
   * File name sent to the server, which reads the type from its extension
   * (`report.pdf`). Default: the path's last component, or `upload` for bytes.
   */
  filename?: string;
}

/** Options for `factCheck` / `guard` — transport options plus relevance scoring */
export interface FactCheckOptions extends RequestOptions {
  /**
   * Original user question. When provided, the response includes a
   * `relevance` block scoring how well the text addresses it —
   * decoupled from the factual verdict (verified + off_topic is valid).
   */
  query?: string;
  /**
   * Relevance scoring mode. Only "fast" (embedding cosine) is currently
   * supported server-side. Requires `query`.
   */
  relevanceMode?: string;
}
