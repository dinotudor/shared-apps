import { describe, expect, it } from "vitest";
import type { Viewer } from "@shared-apps/auth";
import {
  App,
  createCallerFactory,
  memberProcedure,
  protectedProcedure,
  publicProcedure,
  router,
} from "../src/index.ts";
import type { CallLogger } from "../src/index.ts";

const MEMBER: Viewer = { id: "user-1", name: "Ana Teste", role: "member" };

// A plain function is enough of an input parser here: these tests are about logs, not validation.
const named = (raw: unknown) => raw as { name: string };

const testRouter = router({
  things: router({
    list: publicProcedure.query(() => ["a thing"]),
    rename: protectedProcedure.input(named).mutation(({ input }) => ({ renamed: input.name })),
    dinnerOnly: memberProcedure(App.WhatsForDinner)
      .input(named)
      .query(() => "ok"),
    fails: publicProcedure.query(() => {
      throw new Error("internal detail");
    }),
  }),
});

type Line = { level: "info" | "warn" | "error"; fields: Record<string, unknown>; message: string };

/** A caller whose call logs land in the returned array. */
const recordingCaller = (viewer: Viewer | null) => {
  const lines: Line[] = [];
  const record = (level: Line["level"]) => (fields: Record<string, unknown>, message: string) =>
    void lines.push({ level, fields, message });
  const log: CallLogger = { info: record("info"), warn: record("warn"), error: record("error") };
  const caller = createCallerFactory(testRouter)({
    viewer,
    isMemberOf: () => Promise.resolve(false),
    log,
  });
  return { caller, lines };
};

describe("call logs", () => {
  it("logs a query once at info, with its path, type, viewer, duration and outcome", async () => {
    const { caller, lines } = recordingCaller(MEMBER);

    await caller.things.list();

    expect(lines).toHaveLength(1);
    const { level, fields } = lines[0] ?? {};
    const { procedureMs, ...rest } = fields;
    expect(level).toBe("info");
    expect(rest).toEqual({ path: "things.list", type: "query", viewerId: "user-1", outcome: "ok" });
    expect(procedureMs).toBeTypeOf("number");
  });

  it("logs a mutation once, without its input or output", async () => {
    const { caller, lines } = recordingCaller(MEMBER);

    await caller.things.rename({ name: "secret-name@example.com" });

    expect(lines).toHaveLength(1);
    expect(lines[0]?.fields).toMatchObject({ path: "things.rename", type: "mutation" });
    expect(JSON.stringify(lines)).not.toContain("secret-name");
  });

  it("logs a domain error at warn with the code it maps to, and nothing from the input", async () => {
    const { caller, lines } = recordingCaller(MEMBER);

    await expect(caller.things.dinnerOnly({ name: "secret-name" })).rejects.toThrow();

    expect(lines).toHaveLength(1);
    expect(lines[0]?.level).toBe("warn");
    expect(lines[0]?.fields).toMatchObject({ path: "things.dinnerOnly", outcome: "FORBIDDEN" });
    expect(JSON.stringify(lines)).not.toContain("secret-name");
  });

  it("logs a signed-out call with no viewer and its UNAUTHORIZED outcome", async () => {
    const { caller, lines } = recordingCaller(null);

    await expect(caller.things.rename({ name: "x" })).rejects.toThrow();

    expect(lines).toHaveLength(1);
    expect(lines[0]?.fields).toMatchObject({ viewerId: null, outcome: "UNAUTHORIZED" });
  });

  it("logs an unexpected error's code only, leaving the error itself to apps/api", async () => {
    const { caller, lines } = recordingCaller(MEMBER);

    await expect(caller.things.fails()).rejects.toThrow();

    expect(lines).toHaveLength(1);
    expect(lines[0]?.level).toBe("warn");
    expect(lines[0]?.fields).toMatchObject({ outcome: "INTERNAL_SERVER_ERROR" });
    expect(JSON.stringify(lines)).not.toContain("internal detail");
  });
});
