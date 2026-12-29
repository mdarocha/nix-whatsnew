import { readUrl } from "@oh-my-pi/pi-coding-agent/web/read";

const FETCH_TIMEOUT_MS = 30_000;
const FRONT_MATTER = /^---\n.*?\n---\n/s;

export async function request(
  url: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  const response = await fetch(url, {
    headers: { "user-agent": "whatsnew", ...headers },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`${new URL(url).host} answered with ${response.status}`);
  }
  return response;
}

export async function fetchJson<T>(
  url: string,
  headers?: Record<string, string>,
): Promise<T> {
  return (await (await request(url, headers)).json()) as T;
}

/** Empty when the page can't be read or isn't text, such as the check for bots that some hosts put in front. */
export async function fetchText(
  url: string,
  headers?: Record<string, string>,
): Promise<string> {
  try {
    const response = await request(url, headers);
    const type = response.headers.get("content-type") ?? "";
    return type.includes("html") ? "" : await response.text();
  } catch {
    return "";
  }
}

/** Reads any page as Markdown with omp's reader. Empty when it can't be read. */
export async function readPage(url: string): Promise<string> {
  try {
    const { content = "" } = await readUrl(url, {
      browser: false,
      timeoutMs: FETCH_TIMEOUT_MS,
    });
    return content.replace(FRONT_MATTER, "");
  } catch {
    return "";
  }
}
