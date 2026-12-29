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
  reasoning_effort?: string;
  messages: { role: string; content: unknown }[];
  model: string;
  tools: unknown[];
}

const SYSTEM = {
  name: "home",
  modules: ["services.cat"],
  options: { "boot.cat.door.sizes": "[1]", "fish.kind": "cod" },
  moduleFiles: [],
  drivers: [],
  closure: {},
};
const BROKER_TOKEN = "fish";
const LINE = {
  reason: "cat",
  quote: "New purr",
  kind: "change",
  text: "Purrs now.",
};

let server: Bun.Server<undefined>;
let home: string;
let answer: unknown;
let requests: ChatRequest[];
let usageReports: { entries: object[] }[];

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
    {
      choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
      usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 },
    },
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
        new Response(
          "<h2>2.0</h2><p>New purr. Set boot.cat.door.sizes.</p><h2>1.0</h2>First.",
          {
            headers: { "content-type": "text/html" },
          },
        ),
      "/long": () => new Response(`# 2.0\n${"- New purr.\n".repeat(1_000)}`),
      "/v1/snapshot": ({ headers }) =>
        headers.get("authorization") === `Bearer ${BROKER_TOKEN}`
          ? Response.json({
              generation: 1,
              generatedAt: Date.now(),
              serverNowMs: Date.now(),
              refresher: {
                enabled: false,
                intervalMs: 0,
                skewMs: 0,
                nextSweepInMs: 0,
              },
              credentials: [],
            })
          : new Response("denied", { status: 403 }),
      "/v1/usage/observed": async (request) => {
        usageReports.push((await request.json()) as { entries: object[] });
        return Response.json({ ok: true });
      },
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
  usageReports = [];
  answer = { updates: [] };
  home = await mkdtemp(join(tmpdir(), "whatsnew-"));
});

afterEach(() => rm(home, { recursive: true }));

async function logIn({
  models = [{ id: "tabby" }] as object[],
  config = { modelRoles: { smol: "cat/tabby" } } as object,
} = {}): Promise<void> {
  const agent = join(home, ".omp", "agent");
  await mkdir(agent, { recursive: true });
  const cat = {
    baseUrl: `${server.url}v1`,
    apiKey: "secret",
    api: "openai-completions",
    models,
  };
  await Bun.write(
    join(agent, "models.yml"),
    JSON.stringify({ providers: { cat } }),
  );
  await Bun.write(join(agent, "config.yml"), JSON.stringify(config));
}

function start(
  pages: string[],
  env: Record<string, string> = {},
  request: object = {},
) {
  const packages = pages.map((page) => ({
    name: "cat",
    old: "1.0",
    new: "2.0",
    description: null,
    changelog: `${server.url}${page}`,
    homepage: null,
    repository: null,
    revisions: [null, null],
    systems: [{ name: "home", modules: ["services.cat"] }],
  }));
  return Bun.spawn([process.execPath, PROGRAM], {
    env: { HOME: home, PATH: process.env.PATH, ...env },
    stdin: new Blob([
      JSON.stringify({
        packages,
        inputs: [],
        configurations: [],
        systems: [SYSTEM],
        listed: ["cat"],
        ...request,
      }),
    ]),
    stderr: "pipe",
  });
}

async function summarize(...pages: string[]): Promise<unknown> {
  return JSON.parse(await start(pages).stdout.text())?.packages ?? null;
}

function sentUpdates(request = 0): Record<string, unknown>[] {
  return JSON.parse(String(requests[request]!.messages.at(-1)!.content))
    .updates;
}

test("asks the smol model of omp about the part between the versions", async () => {
  await logIn();
  answer = { updates: [{ id: 0, lines: [LINE] }] };

  expect(await summarize("changelog", "missing")).toEqual([
    [{ kind: "change", text: "Purrs now.", systems: [] }],
    [],
  ]);

  expect(requests).toHaveLength(1);
  expect(requests[0]!.model).toBe("tabby");
  expect(requests[0]!.tools).toHaveLength(1);
  expect(JSON.parse(String(requests[0]!.messages.at(-1)!.content))).toEqual({
    systems: [
      {
        name: "home",
        enabledModules: "services.cat",
        configuredOptions: "boot.cat fish.kind",
      },
    ],
    updates: [
      {
        id: 0,
        old: "1.0",
        new: "2.0",
        package: "cat",
        description: null,
        usedBy: ["home: services.cat"],
        releaseNotes: "## 2.0\nNew purr. Set boot.cat.door.sizes.",
        settings: { home: ["boot.cat.door.sizes = [1]"] },
      },
    ],
  });
});

test("uses Haiku with medium effort unless omp has another smol model", async () => {
  await logIn({
    models: [{ id: "tabby" }, { id: "claude-haiku-5-5", reasoning: true }],
    config: {},
  });
  await summarize("changelog");
  expect(requests[0]).toMatchObject({
    model: "claude-haiku-5-5",
    reasoning_effort: "medium",
  });
});

test("automatic effort is medium, because only a session can pick one", async () => {
  await logIn({
    models: [{ id: "tabby", reasoning: true }],
    config: { modelRoles: { smol: "cat/tabby:auto" } },
  });
  await summarize("changelog");
  expect(requests[0]).toMatchObject({ reasoning_effort: "medium" });
});

test("lines that quote something else are dropped", async () => {
  await logIn();
  const madeUp = { ...LINE, quote: "Barks at strangers" };
  answer = { updates: [{ id: 0, lines: [madeUp, LINE] }] };
  expect(await summarize("changelog")).toEqual([
    [{ kind: "change", text: "Purrs now.", systems: [] }],
  ]);
});

test("the most urgent lines come first, and a long answer is cut", async () => {
  await logIn();
  const kinds = [
    "change",
    "security",
    "change",
    "breaking",
    "action",
    "change",
  ];
  answer = {
    updates: [{ id: 0, lines: kinds.map((kind) => ({ ...LINE, kind })) }],
  };
  const [lines] = (await summarize("changelog")) as { kind: string }[][];
  expect(lines!.map(({ kind }) => kind)).toEqual([
    "action",
    "security",
    "breaking",
    "change",
    "change",
  ]);
});

test("updates share a prompt until it is full", async () => {
  await logIn();
  answer = { updates: [{ id: 12, lines: [LINE] }] };
  const summaries = (await summarize(...Array(13).fill("long"))) as unknown[][];
  expect(requests).toHaveLength(2);
  expect(sentUpdates(0).length + sentUpdates(1).length).toBe(13);
  expect(summaries.map((lines) => lines.length)).toEqual([
    ...Array(12).fill(0),
    1,
  ]);
});

test("answers about other packages are ignored", async () => {
  await logIn();
  answer = { updates: [{ id: 7, lines: [LINE] }] };
  expect(await summarize("changelog")).toEqual([[]]);
});

test("changed options are summarized for every configuration", async () => {
  await logIn();
  const line = { ...LINE, quote: "cat.enable: true", text: "Adds a cat." };
  answer = { updates: [{ id: 1, lines: [line] }] };
  const configurations = ["home", "work"].map((name) => ({
    name,
    changes: ["+ cat.enable: true"],
  }));

  const program = start([], {}, { configurations });

  expect(JSON.parse(await program.stdout.text())).toEqual({
    packages: [],
    inputs: [],
    configurations: [
      [],
      [{ kind: "change", text: "Adds a cat.", systems: [] }],
    ],
  });
  expect(sentUpdates()[1]).toEqual({
    id: 1,
    configuration: "work",
    changes: "+ cat.enable: true",
  });
});

test("a malformed answer is asked for again, and then is no summary", async () => {
  await logIn();
  answer = { updates: "none" };
  expect(await summarize("changelog")).toEqual([[]]);
  expect(requests).toHaveLength(2);
});

test("does nothing without omp's settings", async () => {
  expect(await summarize("changelog")).toBeNull();
  expect(await exists(join(home, ".omp"))).toBeFalse();
});

test("the broker gets the usage of every request, even without a usable answer", async () => {
  await logIn();
  answer = { updates: "none" };
  const program = start(["changelog"], {
    OMP_AUTH_BROKER_URL: server.url.origin,
    OMP_AUTH_BROKER_TOKEN: BROKER_TOKEN,
  });
  expect(await program.exited).toBe(0);
  expect(requests).toHaveLength(2);
  expect(usageReports.flatMap(({ entries }) => entries)).toMatchObject([
    {
      provider: "cat",
      model: "tabby",
      requests: 2,
      inputTokens: 20,
      outputTokens: 6,
    },
  ]);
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
