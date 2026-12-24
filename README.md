<p align="center"><img src="https://wauldo.com/img/logo-wauldo.png" alt="Wauldo" width="88"></p>

<h1 align="center">Wauldo TypeScript SDK</h1>

<h3 align="center">Verified AI agents and fact-checking for TypeScript — answers checked against their sources</h3>

<p align="center">
  <strong>An answer alone does not tell you whether its sources back it.</strong><br>
  <strong>Wauldo checks, then returns a verdict and a support score from 0 to 1.</strong>
</p>

<p align="center">Check any text against its source, or run an agent and read its answer together with its verification.</p>

<p align="center">
  <a href="https://www.npmjs.com/package/wauldo"><img src="https://img.shields.io/npm/v/wauldo?style=for-the-badge&logo=npm&logoColor=white&color=3178c6" alt="npm"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/node/v/wauldo?style=for-the-badge&logo=node.js&logoColor=white&color=22c55e" alt="Node >= 18"></a>
  <a href="https://github.com/wauldoai/wauldo-sdk-js/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/wauldo?style=for-the-badge&color=22c55e" alt="License: MIT"></a>
</p>

<p align="center">
  <a href="https://wauldo.com/docs">Docs</a> ·
  <a href="https://wauldo.com/leaderboard">Benchmarks</a> ·
  <a href="https://wauldo.com/pricing">Pricing</a>
</p>

<p align="center"><sub>Node 18+ · types included · zero runtime dependencies · MIT</sub></p>

---

## What this is

Wauldo is an API for AI agents with verification built in: each agent's answer is checked against your documents and comes back with a verdict and a support score from 0 to 1. This package is its official TypeScript client — agents, fact-checking, answers from your documents and OpenAI-compatible chat.

## Quickstart

```bash
npm install wauldo
```

Create a direct API key in [Wauldo Studio](https://wauldo.com/studio/keys). Keep it on a trusted server and pass it as `apiKey`; the SDK sends it as a bearer token.

```typescript
import { HttpClient } from 'wauldo';

const client = new HttpClient({
  baseUrl: 'https://api.wauldo.com',
  apiKey: 'YOUR_API_KEY',
});

const check = await client.factCheck(
  'Returns are accepted within 60 days.',             // the text to check
  'Returns are accepted within 14 days of purchase.', // the source it should rest on
);
console.log(check.verdict, check.action, check.claims[0]?.reason);
```

Example output:

```text
rejected block numerical_mismatch
```

The source says 14 days and the claim says 60: the claim is rejected, the recommended action is to block it, and the reason names the mismatch.

**Then run an agent** (paid plans, see [pricing](https://wauldo.com/pricing)). A run is checked against the documents you uploaded, so the sample uploads the policy first.

```typescript
import { AgentsClient, HttpClient, supportScore } from 'wauldo';

const config = { baseUrl: 'https://api.wauldo.com', apiKey: 'YOUR_API_KEY' };
await new HttpClient(config).ragUpload('Returns are accepted within 14 days of purchase.', 'policy.txt');

const agents = new AgentsClient(config);
const agent = await agents.create({
  name: 'support-bot',
  description: 'Answers questions about the return policy',
  wauldoToml: '[agent]\nname = "support-bot"\n\n[model]\nprovider = "openrouter"\nname = "auto"',
});

const task = await agents.runAndWait(agent.id, 'Can I return a shirt 30 days after purchase?');
console.log(task.result);
if (task.verification) console.log(task.verification.verdict, supportScore(task.verification));
```

`task.result` is the answer, `verdict` says how far the sources back it (`SAFE`, `PARTIAL`, `CONFLICT`, `UNVERIFIED`, …) and `supportScore(...)` returns the support score, which goes from 0 to 1 and rises with the share of its claims that the sources support: 0 when they support none, up to 1 when they support all. With no document uploaded, there is nothing to check against: the verdict is `UNVERIFIED` and the score is 0. An agent name is unique, so `create` works once per name: keep the agent's `id`, or find it again with `agents.list()`.

## Features

- **Verified agent runs** — create an agent, run it, and get the answer with a verdict, a support score and the claims that were checked.
- **Fact-check of any text** — send a text and its source; get a verdict, a recommended action, and the reason for each rejected claim.
- **Answers from your documents** — upload text or files, ask a question, and read the answer with the passages it rests on, or a refusal when they do not hold the answer.
- **Streaming, webhooks and human approval** — follow a run state by state, receive it on a webhook, or pause it until someone approves.
- **OpenAI-compatible chat** — completions, streaming and a conversation helper on the same client.

## Authentication

One direct API key works with every client, on `https://api.wauldo.com`: pass it as `apiKey`, sent as `Authorization: Bearer`.

```typescript
import { AgentsClient, HttpClient } from 'wauldo';

const client = new HttpClient({ baseUrl: 'https://api.wauldo.com', apiKey: 'YOUR_API_KEY' });
const agents = new AgentsClient({ baseUrl: 'https://api.wauldo.com', apiKey: 'YOUR_API_KEY' });
```

`HttpClient` defaults to `http://localhost:3000` and the other clients require `baseUrl`, so pass it each time. Plans and limits are on the [pricing page](https://wauldo.com/pricing).

`AgentsClient`, `MemoryClient`, `WorkflowsClient` and `HistoryClient` also take `tenant` for legacy `tig_live_` credentials. For a managed `wld_live_` key, the SDK omits that override and the server derives the account from the key. `POST /v1/embeddings` is not available to managed client keys; the TypeScript client throws a `ServerError` with code 403 before sending that request.

With a direct key, `client.getUsage()` (`GET /v1/usage`) reports the account's requests this month (`used`, `limit`, `remaining`) and, on the free plans, today (`daily_used`, `daily_limit`, `daily_remaining`). `limit` is `null` on an unmetered plan.

If the account belongs to an organization, `client.getOrgUsage()` (`GET /v1/org/usage`) reports this month's requests of each member account (`total_used`, `accounts[].used`). The API operator's admin credential names the organization instead: `client.getOrgUsage('org-id')` (without it, HTTP 400). A key of an account outside the organization, or naming another organization, gets HTTP 403.

## Usage

### Agents

```typescript
import { AgentsClient, supportScore } from 'wauldo';

const agents = new AgentsClient({ baseUrl: 'https://api.wauldo.com', apiKey: 'YOUR_API_KEY' });
const agent = await agents.create({
  name: 'support-bot',
  description: 'Answers questions about the return policy',
  wauldoToml: '[agent]\nname = "support-bot"\n\n[model]\nprovider = "openrouter"\nname = "auto"',
  preset: 'general_task', // the default workflow; `customPreset` takes an inline one
});

const task = await agents.runAndWait(agent.id, 'Can I return a shirt 30 days after purchase?', {
  verificationMode: 'strict', // or 'balanced', 'permissive' (the default)
});
console.log(task.status, task.result);

const v = task.verification;
if (v) {
  console.log(v.verdict, supportScore(v), v.message ?? '');
  for (const claim of v.claims) console.log(claim.supported, claim.text);
}
```

`runAndWait` is one call: the server holds the response while the run completes, so a quick run comes back verified in a single round-trip. The verdicts are the values of the `Verdict` type: `SAFE`, `PARTIAL`, `UNCERTAIN`, `CONFLICT`, `BLOCK`, `UNVERIFIED` and `INSUFFICIENT_CLAIMS`; `message` gives the context when the verdict is not `SAFE`. Create an agent once and keep its `id`: names are unique within an account, so creating `support-bot` a second time throws an `HttpError` (`agents.list()` finds the existing one).

To follow a run while it executes, start it with `run` and stream its states:

```typescript
import { isTerminalTransition, terminalPayload } from 'wauldo';

const run = await agents.run(agent.id, 'Can I return a shirt 30 days after purchase?');
for await (const event of agents.streamTask(run.task_id)) {
  console.log(event.state_name, `${event.duration_ms} ms`);
  if (isTerminalTransition(event)) {
    const done = terminalPayload(event); // the last event carries the task; null when withheld
    console.log(done?.status, done?.result ?? done?.error);
  }
}
```

An event named `STREAM_LAGGED` is a notice, not a state: the stream fell behind, the run goes on, and the terminal event still comes.

<details>
<summary>Webhooks, sharing and timeouts</summary>

```typescript
import { TaskTimeoutError } from 'wauldo';

// The server POSTs the task to the webhook when the run ends; autoShare returns a public link.
const batch = await agents.run(agent.id, 'Can I return a shirt 30 days after purchase?', undefined, undefined, {
  webhookUrl: 'https://example.com/hooks/wauldo',
  autoShare: true,
});
console.log(batch.share_url);
// Waiting has a limit (360 s by default). Past it, the task keeps running.
try {
  await agents.waitForTask(batch.task_id, { timeoutMs: 60_000 });
} catch (e) {
  if (!(e instanceof TaskTimeoutError)) throw e;
  console.log(`${e.taskId} is still ${e.lastStatus}`);
  await agents.waitForTask(e.taskId); // keep waiting
}
```

The webhook URL must be a public `http(s)` address. A shared link expires 30 days after it is published; `unshareTask` withdraws it earlier. For a long run, pass a larger `timeoutMs`, stream it, or use a webhook.

</details>

<details>
<summary>Human approval</summary>

```typescript
const pending = await agents.run(agent.id, 'Can I return a shirt 30 days after purchase?');
await agents.pauseTask(pending.task_id, 'check the answer before it is sent');
const paused = await agents.getTask(pending.task_id);
console.log(paused.status, paused.decisions); // "paused_for_approval", with the reason
await agents.approveTask(pending.task_id); // it runs again; rejectTask() cancels it instead
```

`waitForTask` and `runAndWait` return as soon as a task is paused (`task.status === 'paused_for_approval'`). A task left paused 7 days without a decision is cancelled.

</details>

<details>
<summary>Failed tasks and error codes</summary>

```typescript
import { taskErrorInfo } from 'wauldo';

// A failed task is not an exception: its error reads "code: message".
const info = taskErrorInfo(task); // { code, message } | null
if (task.status === 'failed' && info) {
  if (info.code === 'invalid_preset' || info.code === 'invalid_agent_config') {
    console.error(`Fix the agent: ${info.message}`);
  } else {
    await agents.resumeTask(task.task_id); // transient: run it again as a new task
  }
}
```

| `info.code` | Meaning | What to do |
|---|---|---|
| `invalid_preset` | The agent names a workflow preset that does not exist | Fix the agent |
| `invalid_agent_config` | The agent's inline workflow could not be loaded | Fix the agent |
| `input_too_large` | The request is too large for the model | Shorten the prompt or use fewer or smaller documents |
| `input_refused` | The model provider's content filter refused the request | Rephrase it: the same request is refused again. It still counts against your quota |
| `rate_limited` | The model service is saturated | Retry in a few minutes |
| `timeout` | The run did not finish within its time limit | Retry, or simplify the request. If a model call got no answer, the request does not count against your quota; if the run as a whole ran out of time, it does |
| `model_unavailable` | The model service is temporarily unavailable | Retry later |
| `sources_unavailable` | Your documents could not be read, so no answer was given | Retry later: the request does not count against your quota |
| `run_failed` | The run failed for another reason | Retry in a few minutes; if it keeps failing, contact support with the run's id: the task id, the workflow execution id, or the X-Trace-Id of the request that ran it |

New codes may be added: handle an unknown one like `run_failed`. An error that does not start with a code (a task cancelled after 7 days without an approval decision) has `code` set to `null` and the whole error in `message`.

</details>

### Fact-check any text

```typescript
import { HttpClient, guardIsBlocked } from 'wauldo';

const client = new HttpClient({ baseUrl: 'https://api.wauldo.com', apiKey: 'YOUR_API_KEY' });

const check = await client.factCheck(
  'Returns are accepted within 60 days.',
  'Returns are accepted within 14 days of purchase.',
);
console.log(`${check.verdict}: ${check.supported_claims} of ${check.total_claims} claims supported`);
for (const claim of check.claims) {
  console.log(`- ${claim.text} -> ${claim.verdict} (${claim.reason ?? 'no reason'})`);
  console.log(`  evidence: ${claim.evidence}`);
}
if (guardIsBlocked(check)) console.log('Do not show this text to the user.');
```

Example output:

```text
rejected: 0 of 1 claims supported
- Returns are accepted within 60 days. -> rejected (numerical_mismatch)
  evidence: Returns are accepted within 14 days of purchase.
Do not show this text to the user.
```

`verdict` is `verified`, `weak` or `rejected`; `action` is `allow`, `review` or `block`; `guardIsSafe(check)` is true for `verified` and `guardIsBlocked(check)` for `block`. The default mode, `'lexical'`, is the fastest: it accepts a claim on its wording, and a meaning check can still reject it, never accept it; pass `'hybrid'` or `'semantic'` as the third argument to also accept on meaning. A claim counts as supported (`supported`, `supported_claims`) when it is `verified`, or `weak` once every claim went through that meaning check; never when two sources disagree on it (`conflicting_sources`), nor while `support_check_warning` says the check was incomplete. `guard` is an alias of `factCheck`.

Pass the user's question as `query` to also learn whether the text answers it. A text can be fully verified and still off-topic: `relevance` never changes the factual verdict. Read it through its `verdict`, not through the raw `score`.

```typescript
const answer = await client.factCheck(
  'Returns are accepted within 14 days of purchase.',
  'Returns are accepted within 14 days of purchase.',
  'lexical',
  { query: 'Can I return a shirt 30 days after purchase?' },
);
console.log(answer.verdict);                     // "verified"
console.log(answer.relevance?.verdict);          // "relevant", "partial" or "off_topic"
console.log(answer.relevance_warning ?? 'none'); // set when relevance could not be computed
```

### Answers from your documents

```typescript
import { HttpClient } from 'wauldo';

const client = new HttpClient({ baseUrl: 'https://api.wauldo.com', apiKey: 'YOUR_API_KEY' });

await client.ragUpload('Returns are accepted within 14 days of purchase.', 'policy.txt');

const result = await client.ragQuery('What is the refund policy?');
console.log(result.answer);
console.log(result.audit?.grounded, result.audit?.confidence, result.audit?.confidence_label);
for (const source of result.sources) {
  console.log(source.document_id, source.score, source.content);
}
```

When the passages do not hold the answer, `result.answer` says that the documents lack the evidence instead of guessing. `audit.grounded` says whether the answer rests on the retrieved passages, and `audit.confidence` is the estimate, from 0 to 1, that those passages answer the question; `result.audit` holds the rest of the audit trail. In it, `sources_conflicts` lists passages that give two figures for the same thing, on a sentence the answer repeats from one of them or in which it gives both: two sentences to read, not a ruling (`undefined`: none was found, not that your documents agree), and `degraded` is `true` when the estimate was read by a simpler reader than usual (`reading_method` and `degradation_reason` say which and why). A file (PDF, DOCX, image or text, 10 MB at most) goes through `client.uploadFile('./return-policy.pdf', { title: 'Return policy' })`. The server replaces the personal data it detects (emails, phone numbers, card numbers, IBANs, social security numbers) with placeholders before indexing; pass `{ piiPolicy: 'keep' }` to store the text as sent. To ask only some documents, pass their ids: `client.ragQuery('What is the refund policy?', 5, { documentIds: [doc.document_id] })`; `result.audit?.document_ids` echoes them. For a follow-up question, pass the conversation before it: `client.ragQuery('And for the Pro plan?', 5, { messages: [{ role: 'user', content: 'How much is Starter?' }, { role: 'assistant', content: 'Starter costs 9 euros.' }] })`; the server rewrites the question to stand alone, then searches and answers that rewrite, and `result.audit?.standalone_query` shows the rewrite. To search a part of your documents by subject or date, tag them at upload (`client.ragUpload(text, undefined, { tags: ['hr', 'contracts'] })`, or `{ tags }` on `uploadFile`) and pass filters: `client.ragQuery('What is the notice period?', 5, { filters: { tags: ['hr'], indexed_from: '2025-01-01' } })` searches only the documents carrying one of the tags, first indexed on or after that day (`indexed_before` ends the range, excluded); `result.audit?.documents_matched` counts the documents selected. To cite a pasted text under the place it comes from, pass it at upload: `client.ragUpload(text, undefined, { sourceUrl: 'https://example.com/refunds' })`.

To let each of your users read only some documents, give each document the groups allowed to read it (`client.ragUpload(text, undefined, { accessGroups: ['hr'] })`, or `{ accessGroups }` on `uploadFile`; `client.setDocumentAccess(docId, ['hr', 'management'])` changes them later, `[]` opens the document to everyone) and pass the groups of the person asking: `client.ragQuery('What is the notice period?', 5, { access: ['hr'] })` reads only the documents without groups and those allowing one of these. Your application says who belongs to which group; a question without `access` reads every document, and `access: []` is a person in no group. Chat and agent runs take the same groups: `client.chat({ model, messages, access: ['hr'] })` and `agents.run(agentId, text, undefined, undefined, { access: ['hr'] })` (also on `runAndWait`) read, and check their answer against, only the documents open to that person.

### Chat and streaming

```typescript
import { HttpClient } from 'wauldo';

const client = new HttpClient({ baseUrl: 'https://api.wauldo.com', apiKey: 'YOUR_API_KEY' });

console.log(await client.chatSimple('auto', 'Write a one-line greeting for a support chat.'));

const stream = client.chatStream({
  model: 'auto',
  messages: [{ role: 'user', content: 'Explain a 14-day return policy in two sentences.' }],
});
for await (const chunk of stream) process.stdout.write(chunk);

const conversation = client.conversation({ system: 'You answer questions about returns.', model: 'auto' });
console.log(await conversation.say('Can I return a shirt 30 days after purchase?'));
console.log(await conversation.say('And after 10 days?')); // the history is sent with it
```

`client.chat(request)` returns the whole `ChatResponse` and `client.listModels()` the available models. A chat response carries no verdict: to check one, pass its text to `factCheck`.

### More clients

All are imported from `wauldo`. The first three take `baseUrl`, `apiKey` and `tenant` like `AgentsClient`, and `MockHttpClient` takes no argument; the [docs](https://wauldo.com/docs) describe the memory and workflow endpoints.

| Client | What it covers |
|---|---|
| `MemoryClient` | Key-value memory by namespace: `set`, `get`, `list`, `search`, `delete` |
| `WorkflowsClient` | State-machine workflows: `create`, `startRun`, `waitForRun` |
| `HistoryClient` | The log of finished tasks: `list`, `iterPages`, `export` (CSV, JSONL or JSON), `deleteTask` |
| `MockHttpClient` | A stand-in for `HttpClient` in tests: fixed chat, embedding and document responses, no server |

### Language-specific notes

- The samples use top-level `await`: run them as ES modules (`.mjs`, `.mts`, or `"type": "module"` in `package.json`), or wrap them in an `async` function.
- No runtime dependency: the clients use what Node 18 ships (`fetch`, streams, `FormData`).
- The package ships an ES module build and a CommonJS build, each with its type declarations: `import { HttpClient } from 'wauldo'` or `const { HttpClient } = require('wauldo')`. Everything is exported from `'wauldo'`; there are no subpath imports.
- Responses are plain objects typed by exported interfaces (`Task`, `TaskVerification`, `GuardResponse`, `RagQueryResponse`, …); their fields keep the API's `snake_case` names, while options are `camelCase`.
- `AgentsClient` (plural) runs deployed agents over the API. `AgentClient` is different: it talks to a local MCP server.

## Error handling

| Error | Thrown when | Also carries |
|---|---|---|
| `WauldoError` | Base class of the SDK's own errors | `message`, `code` |
| `HttpError` | An HTTP client got an HTTP error status; a `ServerError` | `status`, `statusText`, `body` |
| `RateLimitError` | Any HTTP client received a final 429 response | `retryAfter`, `limit`, `remaining`, `resetAt`; also an `HttpError` |
| `ServerError` | An error event inside a stream | `code` |
| `TaskTimeoutError` | A wait on a task ran out; a `TimeoutError` | `taskId`, `lastStatus` |
| `ValidationError` | An argument was refused before anything was sent | `field` |

```typescript
import { AgentsClient, HttpError, RateLimitError, TaskTimeoutError } from 'wauldo';

const agents = new AgentsClient({ baseUrl: 'https://api.wauldo.com', apiKey: 'YOUR_API_KEY' });

try {
  const task = await agents.runAndWait('YOUR_AGENT_ID', 'Can I return a shirt 30 days after purchase?');
  console.log(task.status);
} catch (e) {
  if (e instanceof RateLimitError) console.error(e.retryAfter, e.remaining);
  else if (e instanceof HttpError) console.error(e.status, e.body); // the server's JSON error
  else if (e instanceof TaskTimeoutError) await agents.waitForTask(e.taskId); // keep waiting
  else throw e;
}
```

A failed task is not an exception: read `taskErrorInfo(task)` (see "Failed tasks and error codes" under [Agents](#agents)). A network failure surfaces as the `TypeError` of `fetch`.

**Retries.** `AgentsClient` retries up to 3 times (`maxRetries: 3`): a 429 or 503 on any call, and a 500, 502, 504 or connection failure on a `GET` only, so a `POST` is never replayed after a 500, 502 or 504 and an agent never runs twice. `Retry-After` is honoured, timeouts are not retried, and `maxRetries: 0` turns retries off. `HttpClient` also retries up to 3 times (`maxRetries: 3`) on a 429, 500, 502, 503, 504 or connection failure, whatever the method, and honours `Retry-After`; `chatStream` is not retried. `MemoryClient`, `WorkflowsClient` and `HistoryClient` do not retry.

**Timeouts.** Each request has 120 seconds by default (`timeoutMs`, in milliseconds; 60 for `MemoryClient` and `HistoryClient`); `chat`, `chatStream`, `factCheck`, `ragUpload` and `uploadFile` also take `timeoutMs` for one call. A request that runs out of time rejects with a `DOMException`, named `TimeoutError` from `HttpClient` and `AbortError` from the other clients: it is not the SDK's `TimeoutError` class, so test `e.name`. `runAndWait` and `waitForTask` wait 360 seconds by default (`timeoutMs`), then throw `TaskTimeoutError` while the task keeps running.

## Requirements and versioning

[![Release workflow](https://img.shields.io/github/actions/workflow/status/wauldoai/wauldo-sdk-js/publish.yml?style=flat-square&label=release&logo=github)](https://github.com/wauldoai/wauldo-sdk-js/actions/workflows/publish.yml)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-22c55e?style=flat-square)](https://www.npmjs.com/package/wauldo?activeTab=dependencies)

- Node 18 or later. No runtime dependency.
- The package is in its 0.x series: a minor version can carry a breaking change, and each one is marked in the [changelog](https://github.com/wauldoai/wauldo-sdk-js/blob/main/CHANGELOG.md).

## Contributing

Found a bug? Have a feature request? [Open an issue](https://github.com/wauldoai/wauldo-sdk-js/issues).

---

## Related

- **[wauldo.com](https://wauldo.com)** — the platform
- **[wauldo.com/leaderboard](https://wauldo.com/leaderboard)** — public benchmark, each run listed with its date
- **[wauldo-sdk-python](https://github.com/wauldoai/wauldo-sdk-python)** · **[wauldo-sdk-rust](https://github.com/wauldoai/wauldo-sdk-rust)** — the same API in Python and Rust
- **[wauldo-leaderboard](https://github.com/wauldoai/wauldo-leaderboard)** — the benchmark runner, MIT

---

## License

MIT — see [LICENSE](https://github.com/wauldoai/wauldo-sdk-js/blob/main/LICENSE).

<p align="center"><sub>Built by the Wauldo team. If it is useful to you, a star helps others find it.</sub></p>
