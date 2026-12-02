import { styleText } from "node:util";

/**
 * Readable log lines for a local run (LOG_FORMAT=pretty): one short line per entry, tRPC
 * calls in yellow and failures in red. Production keeps Pino's JSON, which log tools read.
 * Built on node:util instead of pino-pretty, so it adds no dependency (playbook ADR 0004).
 */

// Forced on: pnpm pipes a dev server's output, so a TTY check would always turn colour off.
const paint = (format: Parameters<typeof styleText>[0], text: string) =>
  styleText(format, text, { validateStream: false });

const LEVELS: Record<number, string> = {
  10: "TRACE",
  20: "DEBUG",
  30: "INFO",
  40: "WARN",
  50: "ERROR",
  60: "FATAL",
};

// Shown in their own place on the line, or not at all (pid and hostname say nothing locally).
const HIDDEN = new Set(["level", "time", "pid", "hostname", "msg", "reqId", "err"]);

// The two messages api-core's call line uses (packages/api-core/src/trpc.ts).
const CALL_MESSAGES = new Set(["tRPC call", "tRPC call failed"]);

type Entry = Record<string, unknown> & { level: number; time: number; msg?: string };

const isEntry = (value: unknown): value is Entry =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Entry).level === "number" &&
  typeof (value as Entry).time === "number";

const parse = (line: string): Entry | null => {
  try {
    const value: unknown = JSON.parse(line);
    return isEntry(value) ? value : null;
  } catch {
    // Not JSON (a stray console.log, say): the caller prints it as it came.
    return null;
  }
};

const clock = (time: number) => new Date(time).toTimeString().slice(0, 8);
const ms = (value: unknown) => `${String(Math.round(Number(value)))}ms`;
const text = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));

const callLine = (entry: Entry) => {
  const failed = entry.outcome !== "ok";
  const viewer =
    typeof entry.viewerId === "string" ? `viewer=${entry.viewerId.slice(0, 8)}` : "signed out";
  return [
    paint(failed ? "red" : "yellow", `tRPC ${text(entry.path)}`),
    text(entry.type),
    failed ? paint("red", text(entry.outcome)) : text(entry.outcome),
    ms(entry.procedureMs),
    paint("dim", viewer),
  ];
};

const requestLine = (entry: Entry) => {
  const status = Number(entry.statusCode);
  return [
    `${text(entry.method)} ${text(entry.url)}`,
    status >= 500 ? paint("red", String(status)) : String(status),
    ms(entry.durationMs),
  ];
};

const otherLine = (entry: Entry) => {
  const level = LEVELS[entry.level] ?? String(entry.level);
  const fields = Object.entries(entry)
    .filter(([key]) => !HIDDEN.has(key))
    .map(([key, value]) => `${key}=${text(value)}`);
  return [
    entry.level >= 50 ? paint("red", level) : entry.level >= 40 ? paint("yellow", level) : level,
    entry.msg ?? "",
    ...fields,
  ];
};

const stackOf = (entry: Entry) => {
  const err = entry.err as { stack?: unknown } | undefined;
  return typeof err?.stack === "string"
    ? err.stack
        .split("\n")
        .map((stackLine) => `\n  ${stackLine}`)
        .join("")
    : "";
};

/** One Pino JSON line, as one readable line (plus an error's stack, indented below it). */
export const formatLogLine = (line: string): string => {
  const entry = parse(line);
  if (!entry) return line;
  const parts =
    entry.msg !== undefined && CALL_MESSAGES.has(entry.msg)
      ? callLine(entry)
      : entry.msg === "request"
        ? requestLine(entry)
        : otherLine(entry);
  const reqId = typeof entry.reqId === "string" ? [paint("dim", entry.reqId)] : [];
  return `${[paint("dim", clock(entry.time)), ...parts, ...reqId].join(" ")}${stackOf(entry)}\n`;
};

/** A log stream for buildApp that writes formatted lines to `out` (stdout in main.ts). */
export const prettyLogStream = (out: { write: (text: string) => unknown }) => ({
  write: (line: string) => {
    out.write(formatLogLine(line));
  },
});
