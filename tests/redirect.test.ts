/**
 * A redirect is an error: its target never receives a request, so neither the
 * API key nor the tenant header. Real `fetch`, one local server per test.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AgentsClient } from "../src/agents";
import { HistoryClient } from "../src/history";
import { HttpClient } from "../src/http_client";
import { MemoryClient } from "../src/memory";
import { WorkflowsClient } from "../src/workflows";

let server: Server;
let baseUrl: string;
let paths: string[];

beforeEach(async () => {
  paths = [];
  server = createServer((req, res) => {
    paths.push(req.url ?? "");
    if (req.url === "/elsewhere") res.writeHead(404).end();
    else res.writeHead(302, { Location: "/elsewhere" }).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

async function drain(stream: AsyncIterable<unknown>): Promise<void> {
  for await (const _ of stream) { /* read to the end */ }
}

const chat = { model: "m", messages: [{ role: "user" as const, content: "hi" }] };
const config = () => ({ baseUrl, apiKey: "tig_live_k", tenant: "t" });

/** Every place the kit calls `fetch`. */
const senders: Record<string, () => Promise<unknown>> = {
  fetchWithRetry: () => new HttpClient(config()).listModels(),
  chatStream: () => drain(new HttpClient(config()).chatStream(chat)),
  orchestrateParallel: () => new HttpClient(config()).orchestrateParallel("p"),
  agents: () => new AgentsClient(config()).getTask("t"),
  streamTask: () => drain(new AgentsClient(config()).streamTask("t")),
  memory: () => new MemoryClient(config()).get("n", "k"),
  workflows: () => new WorkflowsClient(config()).list(),
  history: () => new HistoryClient(config()).list(),
};

describe("redirects", () => {
  it.each(Object.keys(senders))("%s: the target receives no request", async (name) => {
    await expect(senders[name]!()).rejects.toMatchObject({ status: 302 });
    expect(paths).toHaveLength(1);
    expect(paths).not.toContain("/elsewhere");
  });
});
