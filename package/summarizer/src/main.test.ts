import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  test,
} from "bun:test";
import { exists, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PROGRAM = process.env.SUMMARIZER ?? join(import.meta.dir, "main.ts");

interface ChatRequest {
  messages: { role: string; content: unknown }[];
  model: string;
  tools: unknown[];
}

let server: Bun.Server<undefined>;
let home: string;
let answer: unknown;
let requests: ChatRequest[];

/** An OpenAI-compatible model that always calls the tool with `answer`. */
function complete(): Response {
  const call = {
    index: 0,
    id: "call",
    function: { name: "report_summaries", arguments: JSON.stringify(answer) },
  };
  const chunks = [
    {
      choices: [
        {
          index: 0,
          delta: {
            role: "assistant",
            tool_calls: [{ ...call, type: "function" }],
          },
        },
      ],
    },
    { choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] },
  ].map(
    (chunk) =>
      `data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", ...chunk })}\n\n`,
  );
  return new Response(`${chunks.join("")}data: [DONE]\n\n`, {
    headers: { "content-type": "text/event-stream" },
  });
}

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    routes: {
      "/changelog": () =>
        new Response("<h2>2.0</h2><p>New purr.</p><h2>1.0</h2>First.", {
          headers: { "content-type": "text/html" },
        }),
      "/v1/snapshot": () => new Response("denied", { status: 403 }),
      "/v1/chat/completions": async (request) => {
        requests.push((await request.json()) as ChatRequest);
        return complete();
      },
    },
    fetch: () => new Response("", { status: 404 }),
  });
});

afterAll(() => server.stop(true));

beforeEach(async () => {
  requests = [];
  answer = { packages: [] };
  home = await mkdtemp(join(tmpdir(), "whatsnew-"));
});

afterEach(() => rm(home, { recursive: true }));

async function logIn(): Promise<void> {
  const agent = join(home, ".omp", "agent");
  await mkdir(agent, { recursive: true });
  const cat = {
    baseUrl: `${server.url}v1`,
    apiKey: "secret",
    api: "openai-completions",
    models: [{ id: "tabby" }],
  };
  await Bun.write(
    join(agent, "models.yml"),
    JSON.stringify({ providers: { cat } }),
  );
  await Bun.write(
    join(agent, "config.yml"),
    JSON.stringify({ modelRoles: { smol: "cat/tabby" } }),
  );
}

function start(pages: string[], env: Record<string, string> = {}) {
  const updates = pages.map((page) => ({
    name: "cat",
    old: "1.0",
    new: "2.0",
    changelog: `${server.url}${page}`,
  }));
  return Bun.spawn([process.execPath, PROGRAM], {
    env: { HOME: home, PATH: process.env.PATH, ...env },
    stdin: new Blob([JSON.stringify(updates)]),
    stderr: "pipe",
  });
}

async function summarize(...pages: string[]): Promise<unknown> {
  return JSON.parse(await start(pages).stdout.text());
}

test("asks the smol model of omp about the part between the versions", async () => {
  await logIn();
  answer = { packages: [{ id: 0, lines: ["Purrs now."] }] };

  expect(await summarize("changelog", "missing")).toEqual([["Purrs now."], []]);

  expect(requests).toHaveLength(1);
  expect(requests[0]!.model).toBe("tabby");
  expect(requests[0]!.tools).toHaveLength(1);
  expect(JSON.parse(String(requests[0]!.messages.at(-1)!.content))).toEqual([
    {
      id: 0,
      name: "cat",
      old: "1.0",
      new: "2.0",
      changelog: "## 2.0\n\nNew purr.\n\n",
    },
  ]);
});

test("answers about other packages are ignored", async () => {
  await logIn();
  answer = { packages: [{ id: 7, lines: ["Barks."] }] };
  expect(await summarize("changelog")).toEqual([[]]);
});

test("a malformed answer is no summary", async () => {
  await logIn();
  answer = { packages: "none" };
  expect(await summarize("changelog")).toEqual([[]]);
});

test("does nothing without omp's settings", async () => {
  expect(await summarize("changelog")).toBeNull();
  expect(await exists(join(home, ".omp"))).toBeFalse();
});

test("a broker that refuses the login is reported on one line", async () => {
  const program = start(["changelog"], {
    OMP_AUTH_BROKER_URL: server.url.origin,
    OMP_AUTH_BROKER_TOKEN: "unused",
  });
  const errors = await program.stderr.text();
  expect(await program.exited).toBe(1);
  expect(errors).toMatch(/^warning: could not log in to a model: .*403.*\n$/);
});
