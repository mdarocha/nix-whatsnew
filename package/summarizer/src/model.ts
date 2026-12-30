import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { type Type, type } from "@oh-my-pi/omptype";
import {
  type AssistantMessage,
  completeSimple,
  type Message,
  retryTransientCompletion,
  type ToolCall,
  validateToolCall,
} from "@oh-my-pi/pi-ai";
import {
  extractTextContent,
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

const MODEL_VARIABLE = "WHATSNEW_MODEL";
// Smaller models report more that doesn't matter to a system, and get worse with more context instead of better.
const DEFAULT_MODEL = "claude-sonnet-5-6:medium,@default:medium,@smol:medium";
/** Includes the reasoning, which takes up to 8,000. */
const MAX_OUTPUT_TOKENS = 20_000;
const COMPLETION_TIMEOUT_MS = 180_000;
/** Rounds in which the model can look things up. The others are for the answer, its correction and its review. */
const MAX_LOOKUP_ROUNDS = 8;
const MAX_ROUNDS = 12;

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

const answerTool = {
  name: "report_summaries",
  description: "Reports the summary of every update.",
  parameters: answerSchema,
};

export type Summary = (typeof answerSchema.infer.updates)[number];
export type SummaryLine = Summary["lines"][number];

/** A tool for the model to look something up before it answers. */
export interface Lookup {
  name: string;
  description: string;
  parameters: Type;
  execute(parameters: never): string;
}

export interface Task {
  prompt: string;
  /** What the model gets as JSON. */
  data: unknown;
  lookups: Lookup[];
  /** Returns what is wrong with an answer, for the model to correct it once. */
  check(summaries: Summary[]): string | undefined;
  /** Asks the model to go over its first answer again. */
  review: string;
}

export type Summarize = (task: Task) => Promise<Summary[]>;

/** Connects to the model for summaries. Undefined when omp isn't set up or logged in. */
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
  let choice = resolve(process.env[MODEL_VARIABLE] || DEFAULT_MODEL);
  if (choice.model && choice.thinkingLevel === AUTO_THINKING) {
    // Only a session picks an effort for it.
    const { provider, id } = choice.model;
    choice = resolve(`${provider}/${id}:medium`);
  }
  const { model, thinkingLevel } = choice;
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

  const complete = async (
    task: Task,
    messages: Message[],
  ): Promise<AssistantMessage> => {
    const response = await retryTransientCompletion(
      () =>
        completeSimple(
          model,
          {
            systemPrompt: [task.prompt],
            messages,
            tools: [...task.lookups, answerTool],
          },
          {
            apiKey: registry.resolver(model),
            maxTokens: MAX_OUTPUT_TOKENS,
            reasoning: toReasoningEffort(concreteThinkingLevel(thinkingLevel)),
            signal: AbortSignal.timeout(COMPLETION_TIMEOUT_MS),
          },
        ),
      { provider: model.provider, onAttempt: reportUsage },
    );
    if (response.stopReason === "error" || response.stopReason === "aborted") {
      throw new Error(response.errorMessage ?? "the model did not answer");
    }
    return response;
  };

  return async (task) => {
    const { data, lookups, check, review } = task;
    const tools = [...lookups, answerTool];
    const messages: Message[] = [
      { role: "user", content: JSON.stringify(data), timestamp: Date.now() },
    ];
    let answer: Summary[] | undefined;
    let mayCorrect = true;

    /** Returns what to tell the model about its answer, or nothing when it is final. */
    const receive = (summaries: Summary[]): string | undefined => {
      const problem = mayCorrect ? check(summaries) : undefined;
      if (problem) {
        throw new Error(problem);
      }
      const isReviewed = answer !== undefined;
      answer = summaries;
      return isReviewed ? undefined : review;
    };

    /** Returns the result of a call, or nothing when the answer is final. */
    const execute = (call: ToolCall, round: number): string | undefined => {
      const parameters = validateToolCall(tools, call);
      if (call.name === answerTool.name) {
        return receive((parameters as typeof answerSchema.infer).updates);
      }
      return round < MAX_LOOKUP_ROUNDS
        ? lookups
            .find(({ name }) => name === call.name)!
            .execute(parameters as never)
        : "No more searches. Report now.";
    };

    /** Returns whether the model has more to do. */
    const advance = async (round: number): Promise<boolean> => {
      const response = await complete(task, messages);
      messages.push(response);
      const calls = response.content.filter((part) => part.type === "toolCall");
      if (calls.length === 0) {
        answer ??= answerSchema.assert(
          parseJsonPayload(extractTextContent(response)),
        ).updates;
        return false;
      }

      for (const call of calls) {
        let text: string | undefined;
        let isError = false;
        try {
          text = execute(call, round);
          if (text === undefined) {
            return false;
          }
        } catch (error) {
          if (call.name === answerTool.name) {
            if (!mayCorrect) {
              throw error;
            }
            mayCorrect = false;
          }
          text = String(error);
          isError = true;
        }
        messages.push({
          role: "toolResult",
          toolCallId: call.id,
          toolName: call.name,
          content: [{ type: "text", text }],
          isError,
          timestamp: Date.now(),
        });
      }
      return true;
    };

    try {
      for (let round = 0; round < MAX_ROUNDS && (await advance(round));) {
        round++;
      }
    } catch (error) {
      // The answer before the review is still good.
      if (!answer) {
        throw error;
      }
    }
    if (!answer) {
      throw new Error("the model did not answer");
    }
    return answer;
  };
}
