import Fastify, { LogController } from "fastify";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AnyTRPCRouter } from "@trpc/server";
import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";
import type { FastifyTRPCPluginOptions } from "@trpc/server/adapters/fastify";
import type { Context } from "@shared-apps/api-core";
import type { Auth } from "@shared-apps/auth";
import type { DatabaseHandle } from "@shared-apps/db";
import type { JobRunner } from "@shared-apps/jobs";
import type { Membership } from "@shared-apps/membership";
import { registerAuthRoute, toHeaders } from "./authRoute.ts";
import type { Config } from "./config.ts";

/**
 * The largest multipart body tRPC reads, such as a dish photo's form: room for a 5 MB
 * photo and the form around it, so the module can answer "too large" itself up to there.
 * Past it, tRPC stops reading and answers 413. JSON bodies keep Fastify's 1 MiB limit.
 */
const TRPC_MAX_BODY_BYTES = 6 * 1024 * 1024;

/** A request's path, without its query string. */
const pathOf = (request: FastifyRequest) => request.url.split("?")[0];

/**
 * The request as Fastify's own error logs show it, without its query string: tRPC queries carry
 * their input there (names, emails, search text), and Google's callback under /api/auth
 * carries the one-time OAuth `code` and `state`.
 */
export const serializeRequest = (request: FastifyRequest) => ({
  method: request.method,
  url: pathOf(request),
  host: request.host,
  remoteAddress: request.ip,
  remotePort: request.socket.remotePort,
});

/**
 * Fastify's request logging, minus its two lines per request (incoming, completed): the
 * onResponse hook in buildApp, or a tRPC call's own line, replaces them. Overridden one
 * by one, because `disableRequestLogging` would also silence Fastify's log of a route's
 * 5xx error with its stack.
 */
class OneLinePerRequest extends LogController {
  override incomingRequest(): void {
    // Replaced by the onResponse hook in buildApp.
  }

  override requestCompleted(
    error: Error | null | undefined,
    ...rest: [FastifyRequest, FastifyReply, Record<string, unknown>?]
  ): void {
    // Only a failure here is news: the onResponse hook logs every completed request.
    if (error) super.requestCompleted(error, ...rest);
  }
}

export type AppDependencies = {
  // Only closed here: the modules hold the connection, through main.ts.
  database: Pick<DatabaseHandle, "close">;
  jobs: Pick<JobRunner, "start" | "stop">;
  auth: Pick<Auth, "handler" | "getSession">;
  membership: Pick<Membership, "isMember">;
  // Built in main.ts from the modules, so this file never changes when a module is
  // added. Tests mount only the procedures they call.
  router: AnyTRPCRouter;
  // Where log lines go: stdout by default, and an array in tests that read them.
  logStream?: { write: (line: string) => void };
};

export const buildApp = (
  config: Pick<Config, "logLevel">,
  { database, jobs, auth, membership, router, logStream }: AppDependencies,
): FastifyInstance => {
  const app = Fastify({
    logger: {
      level: config.logLevel,
      // pid and hostname: one process in one container, so they say nothing.
      base: null,
      serializers: { req: serializeRequest },
      ...(logStream ? { stream: logStream } : {}),
    },
    logController: new OneLinePerRequest(),
    // Batched tRPC calls put every procedure name in one path segment
    // (/trpc/a,b,c); Fastify's default limit of 100 characters rejects them.
    routerOptions: { maxParamLength: 5000 },
  });

  // Part of startup: if pg-boss can't start, listen() fails and the process exits, so
  // the API never serves without its jobs running (ADR 0004).
  app.addHook("onReady", () => jobs.start());
  // preClose runs as soon as close() starts: new requests already get 503, and in-flight
  // ones keep running. So jobs stop taking work and finish alongside those requests,
  // instead of after them, and both are done before onClose closes the database pool.
  app.addHook("preClose", () => jobs.stop());
  // Every app.close() releases the pool: at shutdown, and in tests.
  app.addHook("onClose", () => database.close());

  // One line per request outside tRPC (sign-in, mostly). A tRPC request is covered by
  // its calls' lines, from api-core, so it would only repeat them.
  app.addHook("onResponse", (request, reply, done) => {
    if (!request.url.startsWith("/trpc/")) {
      request.log.info(
        {
          method: request.method,
          url: pathOf(request),
          statusCode: reply.statusCode,
          durationMs: Math.round(reply.elapsedTime * 10) / 10,
        },
        "request",
      );
    }
    done();
  });

  // Silent: the host checks health every few seconds, which would drown the real lines.
  app.get("/health", { logLevel: "silent" }, () => ({ status: "ok" }));
  registerAuthRoute(app, auth);

  const trpcOptions: FastifyTRPCPluginOptions<AnyTRPCRouter>["trpcOptions"] = {
    router,
    maxBodySize: TRPC_MAX_BODY_BYTES,
    // Every call verifies its session against PostgreSQL (playbook ADR 0008): the API
    // trusts the cookie, never the frontend's word about who is signed in.
    createContext: async ({ req, res }): Promise<Context> => {
      const { viewer, headers } = await auth.getSession(toHeaders(req.headers));
      // A renewed session comes with a new cookie. The frontends pass it on to the browser.
      const cookies = headers.getSetCookie();
      if (cookies.length > 0) void res.header("set-cookie", cookies);
      return {
        viewer,
        // Bound to this call's viewer, so a procedure can't ask about someone else.
        isMemberOf: (app) =>
          viewer ? membership.isMember(app, viewer.id) : Promise.resolve(false),
        // The request's logger, so each call's line carries its request id.
        log: req.log,
      };
    },
    onError: ({ error, path, req }) => {
      // Only unexpected failures: client errors (bad input, unknown path) are not ours.
      // Through the request's logger, so the line carries the request id: the same as the
      // call's own line, or the only line when createContext failed before any call ran.
      if (error.code === "INTERNAL_SERVER_ERROR") {
        req.log.error({ err: error, path }, "tRPC procedure failed");
      }
    },
  };
  void app.register(fastifyTRPCPlugin, { prefix: "/trpc", trpcOptions });

  return app;
};
