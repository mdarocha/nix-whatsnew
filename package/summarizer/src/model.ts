import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { type } from "@oh-my-pi/omptype";
import {
  type AssistantMessage,
  completeSimple,
  retryTransientCompletion,
  validateToolCall,
} from "@oh-my-pi/pi-ai";
import {
  extractTextContent,
  extractToolCall,
  parseJsonPayload,
} from "@oh-my-pi/pi-coding-agent/commit/utils";
import { ModelRegistry } from "@oh-my-pi/pi-coding-agent/config/model-registry";
import { resolveModelRoleValue } from "@oh-my-pi/pi-coding-agent/config/model-resolver";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { discoverSessionAuthStorage } from "@oh-my-pi/pi-coding-agent/session/auth-broker-config";
import {
  AUTO_THINKING,
  concreteThinkingLevel,
  toReasoningEffort,
} from "@oh-my-pi/pi-coding-agent/thinking/levels";
import { getAgentDir } from "@oh-my-pi/pi-utils";

const MODEL_ROLE = "smol";
// The role finds the same model at providers with another name for it, or else a similar one.
const DEFAULT_MODEL = `claude-haiku-5-5:medium,@${MODEL_ROLE}:medium`;
/** Includes the reasoning, which takes up to 8,000. */
const MAX_OUTPUT_TOKENS = 20_000;
const COMPLETION_TIMEOUT_MS = 120_000;

const answerSchema = type({
  updates: type({
    id: "number",
    lines: type({
      reason: "string",
      quote: "string",
      kind: "'action' | 'security' | 'breaking' | 'change'",
      "systems?": "string[]",
      text: "string",
    }).array(),
  }).array(),
});

// The only tool the model gets, because the texts it reads are untrusted. It returns the answer and does nothing.
const answerTool = {
  name: "report_summaries",
  description: "Reports the summary of every update.",
  parameters: answerSchema,
};

export type Summary = (typeof answerSchema.infer.updates)[number];
export type SummaryLine = Summary["lines"][number];
/** Asks the model for summaries of what `data` holds, which it gets as JSON. */
export type Summarize = (prompt: string, data: unknown) => Promise<Summary[]>;

/** Connects to the model omp uses for small tasks. Undefined when omp isn't set up or logged in. */
export async function openModel(): Promise<Summarize | undefined> {
  // Opening the credentials would create the directory.
  if (!existsSync(getAgentDir()) && !process.env.OMP_AUTH_BROKER_URL) {
    return undefined;
  }

  // Away from the repository, so its project settings don't apply.
  const settings = await Settings.loadReadOnly({ cwd: homedir() });
  const registry = new ModelRegistry(
    await discoverSessionAuthStorage(undefined, { settings }),
    undefined,
    {
      settings,
    },
  );
  const resolve = (selector: string) =>
    resolveModelRoleValue(selector, registry.getAvailable(), { settings });
  let role = resolve(
    settings.getModelRole(MODEL_ROLE) ? `@${MODEL_ROLE}` : DEFAULT_MODEL,
  );
  if (role.thinkingLevel === AUTO_THINKING) {
    // Only a session picks an effort for it. Without any, the model reports more that doesn't matter to a system and
    // misses important changes.
    role = resolve(`@${MODEL_ROLE}:medium`);
  }
  const { model, thinkingLevel } = role;
  if (!model) {
    return undefined;
  }

  // Only a session does this by itself. Nothing happens without a broker.
  const reportUsage = ({
    provider,
    model,
    timestamp,
    usage,
  }: AssistantMessage) => {
    if (usage.input + usage.output + usage.cacheRead + usage.cacheWrite > 0) {
      registry.authStorage.usage.observe({
        provider,
        model,
        at: timestamp,
        usage,
        costUsd: usage.cost.total,
      });
    }
  };

  return async (prompt, data) => {
    const response = await retryTransientCompletion(
      () =>
        completeSimple(
          model,
          {
            systemPrompt: [prompt],
            messages: [
              {
                role: "user",
                content: JSON.stringify(data),
                timestamp: Date.now(),
              },
            ],
            tools: [answerTool],
          },
          {
            apiKey: registry.resolver(model),
            maxTokens: MAX_OUTPUT_TOKENS,
            reasoning: toReasoningEffort(concreteThinkingLevel(thinkingLevel)),
            signal: AbortSignal.timeout(COMPLETION_TIMEOUT_MS),
            oneOff: true,
          },
        ),
      { provider: model.provider, onAttempt: reportUsage },
    );
    if (response.stopReason === "error" || response.stopReason === "aborted") {
      throw new Error(response.errorMessage ?? "the model did not answer");
    }

    const call = extractToolCall(response, answerTool.name);
    const answer = call
      ? validateToolCall([answerTool], call)
      : answerSchema.assert(parseJsonPayload(extractTextContent(response)));
    return (answer as typeof answerSchema.infer).updates;
  };
}
