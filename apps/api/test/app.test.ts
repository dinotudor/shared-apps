import { afterEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { publicProcedure, router } from "@shared-apps/api-core";
import { buildApp } from "../src/app.ts";
import type { AppDependencies } from "../src/app.ts";
import { createAppRouter } from "../src/router.ts";
import { testModules } from "./support/testModules.ts";

let app: FastifyInstance | undefined;

const config = { logLevel: "silent" } as const;

// No procedure here queries the database or sends a job, so these tests need no container.
const database = { close: () => Promise.resolve() };
const jobs = { start: () => Promise.resolve(), stop: () => Promise.resolve() };
// Nobody is signed in, and nothing here goes through /api/auth.
const auth = {
  handler: () => Promise.resolve(new Response(null, { status: 404 })),
  getSession: () => Promise.resolve({ viewer: null, headers: new Headers() }),
};
// No procedure here is for members only.
const membership = { isMember: () => Promise.resolve(false) };
// The real procedures, none of which reaches a module here.
const appRouter = createAppRouter(testModules());

const startApp = async (router: AppDependencies["router"] = appRouter) => {
  app = buildApp(config, { database, jobs, auth, membership, router });
  await app.ready();
  return app;
};

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("api", () => {
  it("responds 200 on GET /health", async () => {
    const api = await startApp();

    const response = await api.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
  });

  it("starts without Fastify deprecation warnings", async () => {
    // Catches warnings Fastify emits every time, as FSTDEP023 is. A once-per-process one
    // could already have fired in an earlier test of this file.
    const warnings: Error[] = [];
    const collect = (warning: Error) => void warnings.push(warning);
    process.on("warning", collect);
    try {
      await startApp();
      // Node emits warnings on a later tick.
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      process.off("warning", collect);
    }

    expect(warnings.filter((warning) => warning.name === "FastifyDeprecation")).toEqual([]);
  });

  it("answers the health.ping tRPC query at /trpc with { ok: true }", async () => {
    const api = await startApp();

    const response = await api.inject({ method: "GET", url: "/trpc/health.ping" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ result: { data: { ok: true } } });
  });

  it("answers batched tRPC calls whose combined path is long", async () => {
    const api = await startApp();
    const calls = 12; // "health.ping" × 12 joined by commas is longer than 100 characters

    const response = await api.inject({
      method: "GET",
      url: `/trpc/${Array<string>(calls).fill("health.ping").join(",")}?batch=1`,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(Array(calls).fill({ result: { data: { ok: true } } }));
  });

  describe("a form with a file, as the Edit screen sends a dish photo", () => {
    // Reports the size of the file it is sent.
    const uploads = router({
      upload: publicProcedure
        .input(z.instanceof(FormData))
        .mutation(({ input }) => ({ bytes: (input.get("photo") as File).size })),
    });

    /**
     * Posts a form with `bytes` zeros as its photo, over real HTTP: Fastify's inject() fakes
     * the request stream in a way tRPC's adapter can't read a multipart body from.
     */
    const upload = async (bytes: number) => {
      const api = await startApp(uploads);
      const address = await api.listen({ port: 0, host: "127.0.0.1" });
      const form = new FormData();
      form.set("photo", new File([new Uint8Array(bytes)], "photo.jpg", { type: "image/jpeg" }));
      return fetch(`${address}/trpc/upload`, { method: "POST", body: form });
    };

    // Over the 5 MB a photo may be, so the dishes module can say "too large" itself.
    it("accepts a file just over 5 MB", async () => {
      const response = await upload(5.5 * 1024 * 1024);

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ result: { data: { bytes: 5.5 * 1024 * 1024 } } });
    });

    it("refuses a body over 6 MB without reading the rest, as 413", async () => {
      const response = await upload(7 * 1024 * 1024);

      expect(response.status).toBe(413);
    });
  });

  it("logs an unexpected procedure error with its path, and returns 500", async () => {
    const failure = new Error("database unreachable");
    const api = await startApp(
      router({
        broken: publicProcedure.query(() => {
          throw failure;
        }),
      }),
    );
    const logError = vi.spyOn(api.log, "error");

    const response = await api.inject({ method: "GET", url: "/trpc/broken" });

    expect(response.statusCode).toBe(500);
    expect(logError).toHaveBeenCalledOnce();
    const [logged] = logError.mock.calls[0] as [{ path: string; err: Error }];
    expect(logged.path).toBe("broken");
    expect(logged.err.cause).toBe(failure);
  });

  it("does not log client errors, such as an unknown procedure, as errors", async () => {
    const api = await startApp();
    const logError = vi.spyOn(api.log, "error");

    const response = await api.inject({ method: "GET", url: "/trpc/health.nope" });

    expect(response.statusCode).toBe(404);
    expect(logError).not.toHaveBeenCalled();
  });
});

describe("request logs", () => {
  /** Starts an API that logs at info level, and returns its log lines. */
  const startLogging = async (
    overrides: Partial<AppDependencies> = {},
    addRoutes: (api: FastifyInstance) => void = () => undefined,
  ) => {
    const lines: string[] = [];
    app = buildApp(
      { logLevel: "info" },
      {
        database,
        jobs,
        auth,
        membership,
        router: appRouter,
        logStream: { write: (line) => void lines.push(line) },
        ...overrides,
      },
    );
    addRoutes(app);
    await app.ready();
    return { api: app, lines };
  };

  /** Sends one GET and returns the lines it logged. */
  const linesOf = async (url: string) => {
    const { api, lines } = await startLogging();
    await api.inject({ method: "GET", url });
    return lines;
  };
  const logsOf = async (url: string) => (await linesOf(url)).join("\n");

  type LogLine = { level: number; reqId?: string; msg: string; [field: string]: unknown };
  const parse = (lines: string[]) => lines.map((line) => JSON.parse(line) as LogLine);
  const callLinesIn = (lines: string[]) =>
    parse(lines).filter((line) => line.msg.startsWith("tRPC call"));

  it("logs a tRPC call without its input, which can hold names or emails", async () => {
    const input = encodeURIComponent(JSON.stringify({ email: "ana@example.com" }));

    const logged = await logsOf(`/trpc/health.ping?input=${input}`);

    expect(logged).toContain("health.ping");
    expect(logged).not.toContain("ana");
    expect(logged).not.toContain("input=");
  });

  it("logs each tRPC query and mutation once, tied to its request", async () => {
    const { api, lines } = await startLogging({
      router: router({
        things: router({
          list: publicProcedure.query(() => []),
          add: publicProcedure.mutation(() => "added"),
        }),
      }),
    });

    await api.inject({ method: "GET", url: "/trpc/things.list" });
    await api.inject({ method: "POST", url: "/trpc/things.add", payload: {} });

    const calls = callLinesIn(lines);
    expect(calls).toMatchObject([
      { level: 30, path: "things.list", type: "query", viewerId: null, outcome: "ok" },
      { level: 30, path: "things.add", type: "mutation", viewerId: null, outcome: "ok" },
    ]);
    const [first, second] = calls.map((line) => line.reqId);
    expect(first).toEqual(expect.any(String));
    expect(second).toEqual(expect.any(String));
    expect(first).not.toBe(second);
  });

  it("logs an unexpected procedure error once at error level, beside its call line", async () => {
    const { api, lines } = await startLogging({
      router: router({
        broken: publicProcedure.query(() => {
          throw new Error("database unreachable");
        }),
      }),
    });

    await api.inject({ method: "GET", url: "/trpc/broken" });

    const errors = parse(lines).filter((line) => line.level >= 50);
    const calls = callLinesIn(lines);
    expect(errors).toMatchObject([{ path: "broken" }]);
    expect(JSON.stringify(errors[0]?.err)).toContain("database unreachable");
    expect(calls).toMatchObject([{ level: 40, path: "broken", outcome: "INTERNAL_SERVER_ERROR" }]);
    expect(errors[0]?.reqId).toBeDefined();
    expect(errors[0]?.reqId).toBe(calls[0]?.reqId);
  });

  it("logs a tRPC call as its one line, without Fastify's request lines", async () => {
    const lines = parse(await linesOf("/trpc/health.ping"));

    expect(lines.map((line) => line.msg)).toEqual(["tRPC call"]);
  });

  it("logs a request outside tRPC as one line, without its query string", async () => {
    // Google's callback carries the one-time OAuth code in its query string.
    const lines = parse(await linesOf("/api/auth/callback/google?code=secret-code&state=s"));

    expect(lines).toMatchObject([
      { msg: "request", method: "GET", url: "/api/auth/callback/google", statusCode: 404 },
    ]);
    expect(lines[0]?.durationMs).toBeTypeOf("number");
    expect(JSON.stringify(lines)).not.toContain("secret-code");
  });

  it("leaves out pid and hostname, which say nothing in a single container", async () => {
    const [line] = parse(await linesOf("/trpc/health.ping"));

    expect(line).not.toHaveProperty("pid");
    expect(line).not.toHaveProperty("hostname");
  });

  it("logs an error a route outside tRPC throws, in full, with its request id", async () => {
    const { api, lines } = await startLogging({}, (routes) => {
      routes.get("/kaboom", () => {
        throw new Error("kaboom");
      });
    });

    await api.inject({ method: "GET", url: "/kaboom?token=secret-token" });

    const errors = parse(lines).filter((line) => line.level >= 50);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.reqId).toEqual(expect.any(String));
    expect(JSON.stringify(errors[0]?.err)).toContain("kaboom");
    expect(JSON.stringify(lines)).not.toContain("secret-token");
  });

  it("logs a session check that fails before any procedure runs, with its request id", async () => {
    const { api, lines } = await startLogging({
      auth: { ...auth, getSession: () => Promise.reject(new Error("database unreachable")) },
    });

    await api.inject({ method: "GET", url: "/trpc/health.ping" });

    const errors = parse(lines).filter((line) => line.level >= 50);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.reqId).toEqual(expect.any(String));
    expect(JSON.stringify(errors[0]?.err)).toContain("database unreachable");
  });

  it("does not log health checks, which the host sends every few seconds", async () => {
    const logged = await logsOf("/health");

    expect(logged).not.toContain("/health");
  });
});

describe("background jobs", () => {
  it("starts the job runner when the app is ready", async () => {
    const start = vi.fn(() => Promise.resolve());
    app = buildApp(config, {
      database,
      auth,
      membership,
      router: appRouter,
      jobs: { ...jobs, start },
    });

    await app.ready();

    expect(start).toHaveBeenCalledOnce();
  });

  it("does not start when the job runner can't start", async () => {
    const failure = new Error("connect ECONNREFUSED");
    app = buildApp(config, {
      database,
      auth,
      membership,
      router: appRouter,
      jobs: { ...jobs, start: () => Promise.reject(failure) },
    });

    await expect(app.ready()).rejects.toBe(failure);
  });

  it("stops the job runner on close, before the database closes", async () => {
    const calls: string[] = [];
    app = buildApp(config, {
      database: { ...database, close: () => Promise.resolve(void calls.push("database")) },
      jobs: { ...jobs, stop: () => Promise.resolve(void calls.push("jobs")) },
      auth,
      membership,
      router: appRouter,
    });
    await app.ready();

    await app.close();
    app = undefined;

    expect(calls).toEqual(["jobs", "database"]);
  });
});
