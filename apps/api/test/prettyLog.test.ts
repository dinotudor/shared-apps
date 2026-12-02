import { stripVTControlCharacters, styleText } from "node:util";
import { describe, expect, it } from "vitest";
import { formatLogLine } from "../src/prettyLog.ts";

// 2026-12-02T20:50:39Z. The clock part depends on the machine's time zone, so tests
// match it as a pattern and check the rest literally.
const TIME = 1_796_244_639_000;
const line = (fields: Record<string, unknown>) =>
  JSON.stringify({ level: 30, time: TIME, ...fields }) + "\n";
const plain = (formatted: string) => stripVTControlCharacters(formatted);

describe("formatLogLine", () => {
  it("prints a tRPC call as one short yellow line", () => {
    const formatted = formatLogLine(
      line({
        reqId: "req-e",
        path: "dishes.list",
        type: "query",
        viewerId: "xJlEztnk3msIT8JvOVJrcE5oEjKLpGlX",
        procedureMs: 32.1,
        outcome: "ok",
        msg: "tRPC call",
      }),
    );

    expect(plain(formatted)).toMatch(
      /^\d\d:\d\d:\d\d tRPC dishes\.list query ok 32ms viewer=xJlEztnk req-e\n$/,
    );
    expect(formatted).toContain(styleText("yellow", "tRPC dishes.list", { validateStream: false }));
  });

  it("prints a failed tRPC call in red, with its code", () => {
    const formatted = formatLogLine(
      line({
        level: 40,
        reqId: "req-f",
        path: "dishes.rate",
        type: "mutation",
        viewerId: null,
        procedureMs: 0.4,
        outcome: "UNAUTHORIZED",
        msg: "tRPC call failed",
      }),
    );

    expect(plain(formatted)).toMatch(
      /^\d\d:\d\d:\d\d tRPC dishes\.rate mutation UNAUTHORIZED 0ms signed out req-f\n$/,
    );
    expect(formatted).toContain(styleText("red", "tRPC dishes.rate", { validateStream: false }));
  });

  it("prints a request outside tRPC as method, url, status and time", () => {
    const formatted = formatLogLine(
      line({
        reqId: "req-g",
        method: "GET",
        url: "/api/auth/get-session",
        statusCode: 200,
        durationMs: 12.4,
        msg: "request",
      }),
    );

    expect(plain(formatted)).toMatch(
      /^\d\d:\d\d:\d\d GET \/api\/auth\/get-session 200 12ms req-g\n$/,
    );
  });

  it("prints an error in red with its stack on the following lines", () => {
    const formatted = formatLogLine(
      line({
        level: 50,
        reqId: "req-h",
        path: "broken",
        err: { type: "TRPCError", message: "boom", stack: "TRPCError: boom\n    at here" },
        msg: "tRPC procedure failed",
      }),
    );

    expect(plain(formatted)).toMatch(
      /^\d\d:\d\d:\d\d ERROR tRPC procedure failed path=broken req-h\n {2}TRPCError: boom\n {6}at here\n$/,
    );
    expect(formatted).toContain(styleText("red", "ERROR", { validateStream: false }));
  });

  it("prints any other line as its level, message and fields", () => {
    const formatted = formatLogLine(line({ jobId: "3e74101b", msg: "heartbeat" }));

    expect(plain(formatted)).toMatch(/^\d\d:\d\d:\d\d INFO heartbeat jobId=3e74101b\n$/);
  });

  it("prints a message that only starts like a call's as an ordinary line", () => {
    const formatted = formatLogLine(line({ msg: "tRPC call budget exceeded", limit: 5 }));

    expect(plain(formatted)).toMatch(/^\d\d:\d\d:\d\d INFO tRPC call budget exceeded limit=5\n$/);
  });

  it("passes a line that isn't JSON through unchanged", () => {
    expect(formatLogLine("not json\n")).toBe("not json\n");
  });
});
