import { initTRPC, TRPCError } from "@trpc/server";
import type { Viewer } from "@shared-apps/auth";
import type { App } from "./apps.ts";
import { DomainError, DomainErrorKind, NotAMemberError } from "./errors.ts";

export type Context = {
  /** Who is signed in, from a session apps/api verified for this call. Null when nobody is. */
  viewer: Viewer | null;
  /**
   * Whether the viewer is a member of the app; false when nobody is signed in. A function,
   * not a module import: modules depend on api-core, so apps/api passes membership in here.
   * Queried only by member-only procedures.
   */
  isMemberOf: (app: App) => Promise<boolean>;
  /**
   * Where each call logs its one line: apps/api passes the request's Pino logger, so the
   * line carries the request id. Required, so an app can't drop every call's line by
   * forgetting it; code that calls procedures directly passes `silentCallLogger`.
   */
  log: CallLogger;
};

/**
 * The subset of Pino (Fastify's `request.log`) a call logs through: its one line here, and
 * an unexpected error in full from apps/api's onError.
 */
export type CallLogger = {
  info: (fields: Record<string, unknown>, message: string) => void;
  warn: (fields: Record<string, unknown>, message: string) => void;
  error: (fields: Record<string, unknown>, message: string) => void;
};

const ignore = () => undefined;

/** Logs nothing: for tests and scripts that call procedures directly. */
export const silentCallLogger: CallLogger = { info: ignore, warn: ignore, error: ignore };

const t = initTRPC.context<Context>().create({
  // isDev is fixed: tRPC's default reads NODE_ENV (env access outside apps/api,
  // ADR 0012) and adds stack traces to responses. Stacks belong in the logs.
  isDev: false,
  errorFormatter: ({ shape, error }) => {
    const domainCode = error.cause instanceof DomainError ? error.cause.code : null;
    // tRPC copies an unexpected error's own message into the response, which can carry
    // SQL, names or emails. Callers get a generic one; apps/api logs the original in full.
    const message =
      error.code === "INTERNAL_SERVER_ERROR" ? "Internal server error" : shape.message;
    return { ...shape, message, data: { ...shape.data, domainCode } };
  },
});

export const router = t.router;
export const createCallerFactory = t.createCallerFactory;

// The one place domain errors become tRPC errors (playbook ADR 0012), by kind, not by code
// (docs/adr/0010). A Record, so a new DomainErrorKind without a status here doesn't compile.
const STATUS_BY_KIND: Record<DomainErrorKind, TRPCError["code"]> = {
  [DomainErrorKind.NotFound]: "NOT_FOUND",
  [DomainErrorKind.RuleViolated]: "BAD_REQUEST",
  [DomainErrorKind.Forbidden]: "FORBIDDEN",
};

// One line per call, from the outermost middleware so it sees the code a domain error maps
// to. Never the input or output: they can hold names, emails or tokens (#65). Unexpected
// errors are logged in full by apps/api's onError, so this line only names their code.
const logCall = t.middleware(async ({ ctx, path, type, next }) => {
  const start = performance.now();
  const result = await next();
  const fields = {
    path,
    type,
    viewerId: ctx.viewer?.id ?? null,
    // The procedure and its middlewares only: the session check in createContext runs
    // before any middleware. The whole request's time is on Fastify's side.
    procedureMs: Math.round((performance.now() - start) * 10) / 10,
    outcome: result.ok ? "ok" : result.error.code,
  };
  if (result.ok) ctx.log.info(fields, "tRPC call");
  else ctx.log.warn(fields, "tRPC call failed");
  return result;
});

// Every procedure starts here. tRPC wraps anything a procedure or a later middleware throws
// as INTERNAL_SERVER_ERROR, with the original as `cause`: a domain error gets its own
// status instead, so it is neither a 500 for the client nor logged as unexpected.
const baseProcedure = t.procedure.use(logCall).use(async ({ next }) => {
  const result = await next();
  if (!result.ok && result.error.cause instanceof DomainError) {
    const cause = result.error.cause;
    throw new TRPCError({ code: STATUS_BY_KIND[cause.kind], cause });
  }
  return result;
});

/**
 * Open to everyone, signed in or not. Use it only on purpose: every procedure without a
 * session check must be listed in apps/api's public procedures test.
 */
export const publicProcedure = baseProcedure;

/** The default for every procedure: rejects calls without a session as UNAUTHORIZED. */
export const protectedProcedure = baseProcedure.use(({ ctx, next }) => {
  if (!ctx.viewer) throw new TRPCError({ code: "UNAUTHORIZED" });
  return next({ ctx: { viewer: ctx.viewer } });
});

/** For admins only: members get FORBIDDEN. */
export const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.viewer.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
  return next();
});

/**
 * For members of `app` only. Anyone else signed in gets FORBIDDEN with the domain code
 * `not_a_member`, admins included: the `admin` role is not a membership.
 */
export const memberProcedure = (app: App) =>
  protectedProcedure.use(async ({ ctx, next }) => {
    if (!(await ctx.isMemberOf(app))) throw new NotAMemberError();
    return next();
  });
