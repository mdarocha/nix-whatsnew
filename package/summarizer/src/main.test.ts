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
  tools?: unknown[];
}

const SYSTEM = {
  name: "home",
  modules: ["services.cat"],
  options: { "boot.cat.door.sizes": "[1]", "fish.kind": "cod" },
  moduleFiles: [],
  machine: null,
  closure: {},
  installed: { cat: { "1.0": ["dog"], "2.0": ["system-path"] } },
  dependencies: { cat: ["fur"] },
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
/** What the model looks up before it answers. */
let lookups: { name: string; arguments: object }[];
let requests: ChatRequest[];
let usageReports: { entries: object[] }[];

/** An OpenAI-compatible model that calls the tools with `lookups` one by one, and then always with `answer`. */
function complete(): Response {
  const next = lookups.shift() ?? {
    name: "report_summaries",
    arguments: answer,
  };
  const call = {
    index: 0,
    id: `call${requests.length}`,
    function: { name: next.name, arguments: JSON.stringify(next.arguments) },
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
        const body = (await request.json()) as ChatRequest;
        if (!body.tools) {
          // omp first finds out how to set the effort of a model it doesn't know.
          return new Response("", { status: 400 });
        }
        requests.push(body);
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
  lookups = [];
  home = await mkdtemp(join(tmpdir(), "whatsnew-"));
});

afterEach(() => rm(home, { recursive: true }));

async function logIn({
  models = [{ id: "tabby" }] as object[],
  config = { modelRoles: { default: "cat/tabby" } } as object,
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
        ...request,
      }),
    ]),
    stderr: "pipe",
  });
}

async function summarize(...pages: string[]): Promise<unknown> {
  return JSON.parse(await start(pages).stdout.text())?.packages ?? null;
}

function sentData(request = 0) {
  const message = requests[request]!.messages.find(
    ({ role }) => role === "user",
  );
  return JSON.parse(String(message!.content)) as {
    systems: object[];
    updates: Record<string, unknown>[];
  };
}

/** What the model was told about its last call before a request. */
function lastResult(request: number): string {
  return String(requests[request]!.messages.at(-1)!.content);
}

test("asks a model of omp about the part between the versions", async () => {
  await logIn();
  answer = { updates: [{ id: 0, lines: [LINE] }] };

  expect(await summarize("changelog", "missing")).toEqual([
    [{ kind: "change", text: "Purrs now.", systems: [] }],
    [],
  ]);

  expect(requests[0]!.model).toBe("tabby");
  expect(sentData()).toEqual({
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
        installed: {
          home: "1.0 needed by dog; 2.0 needed by system-path",
        },
        builtWith: { home: "fur" },
        releaseNotes: "## 2.0\nNew purr. Set boot.cat.door.sizes.",
        settings: { home: ["boot.cat.door.sizes = [1]"] },
      },
    ],
  });
});

test("uses Sonnet with medium effort when omp has it", async () => {
  await logIn({
    models: [{ id: "tabby" }, { id: "claude-sonnet-5-6", reasoning: true }],
  });
  await summarize("changelog");
  expect(requests[0]).toMatchObject({
    model: "claude-sonnet-5-6",
    reasoning_effort: "medium",
  });
});

test("another model can be chosen, whose automatic effort is medium", async () => {
  await logIn({
    models: [{ id: "tabby" }, { id: "tom", reasoning: true }],
  });
  const program = start(["changelog"], { WHATSNEW_MODEL: "cat/tom:auto" });
  expect(await program.exited).toBe(0);
  expect(requests[0]).toMatchObject({
    model: "tom",
    reasoning_effort: "medium",
  });
});

test("the model can search the whole text and the systems before it answers", async () => {
  await logIn();
  lookups = [
    { name: "search_update", arguments: { id: 0, terms: ["PURR"] } },
    { name: "search_update", arguments: { id: 9, terms: ["purr"] } },
    { name: "search_systems", arguments: { terms: ["fish"] } },
  ];
  answer = { updates: [{ id: 0, lines: [LINE] }] };

  expect(await summarize("changelog")).toEqual([
    [{ kind: "change", text: "Purrs now.", systems: [] }],
  ]);
  expect(lastResult(1)).toContain("New purr. Set boot.cat.door.sizes.");
  expect(lastResult(2)).toBe("Unknown id.");
  expect(lastResult(3)).toBe("home: fish.kind = cod");
});

test("a model that keeps searching has to answer", async () => {
  await logIn();
  lookups = Array.from({ length: 9 }, () => ({
    name: "search_systems",
    arguments: { terms: ["fish"] },
  }));
  answer = { updates: [{ id: 0, lines: [LINE] }] };
  expect(await summarize("changelog")).toEqual([
    [{ kind: "change", text: "Purrs now.", systems: [] }],
  ]);
  expect(lastResult(9)).toBe("No more searches. Report now.");
});

test("the model reviews its answer, and the second one counts", async () => {
  await logIn();
  const report = (text: string) => ({
    updates: [{ id: 0, lines: [{ ...LINE, text }] }],
  });
  lookups = [{ name: "report_summaries", arguments: report("Draft.") }];
  answer = report("Final.");
  expect(await summarize("changelog")).toEqual([
    [{ kind: "change", text: "Final.", systems: [] }],
  ]);
  expect(lastResult(1)).toStartWith("Now review your lines");
});

test("the first answer is kept when the review fails", async () => {
  await logIn();
  const first = { updates: [{ id: 0, lines: [LINE] }] };
  lookups = [{ name: "report_summaries", arguments: first }];
  answer = { updates: "none" };
  expect(await summarize("changelog")).toEqual([
    [{ kind: "change", text: "Purrs now.", systems: [] }],
  ]);
});

test("a made-up quote goes back to the model once, and is then dropped", async () => {
  await logIn();
  const madeUp = { ...LINE, quote: "Barks at strangers" };
  answer = { updates: [{ id: 0, lines: [madeUp, LINE] }] };
  expect(await summarize("changelog")).toEqual([
    [{ kind: "change", text: "Purrs now.", systems: [] }],
  ]);
  // The answer, its correction and its review.
  expect(requests).toHaveLength(3);
  expect(lastResult(1)).toContain("0: Barks at strangers");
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
  // Every prompt gets an answer and its review.
  expect(requests).toHaveLength(4);
  expect(sentData(0).updates.length + sentData(1).updates.length).toBe(13);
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
  expect(sentData().updates[1]).toEqual({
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
