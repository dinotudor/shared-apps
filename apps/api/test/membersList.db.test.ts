import { TRPCError } from "@trpc/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { App, createCallerFactory, silentCallLogger } from "@shared-apps/api-core";
import type { Viewer } from "@shared-apps/auth";
import { createTestUser } from "@shared-apps/auth/testing";
import { startTestDatabase } from "@shared-apps/db/testing";
import type { TestDatabase } from "@shared-apps/db/testing";
import { createMembership } from "@shared-apps/membership";
import type { Membership } from "@shared-apps/membership";
import { createMembers } from "../src/members.ts";
import { createAppRouter } from "../src/router.ts";
import { testModules } from "./support/testModules.ts";

let database: TestDatabase;
let membership: Membership;

const ANA: Viewer = { id: "ana", name: "Ana Teste", role: "member" };

/** Calls the procedures as `viewer`, with membership as the database has it. */
const callerFor = (viewer: Viewer | null) =>
  createCallerFactory(
    createAppRouter(testModules({ members: createMembers({ db: database.db, membership }) })),
  )({
    viewer,
    log: silentCallLogger,
    isMemberOf: (app) => (viewer ? membership.isMember(app, viewer.id) : Promise.resolve(false)),
  });

const errorOf = async (call: Promise<unknown>) => {
  const error: unknown = await call.catch((caught: unknown) => caught);
  if (!(error instanceof TRPCError)) throw new Error(`expected a TRPCError, got ${String(error)}`);
  return error;
};

beforeAll(async () => {
  database = await startTestDatabase();
  membership = createMembership(database.db);
  for (const [id, name] of [
    ["ana", "Ana Teste"],
    ["bruno", "Bruno Teste"],
    ["caio", "Caio Teste"],
    ["dora", "Dora Teste"],
  ]) {
    await createTestUser(database.db, { id, name, email: `${id}@example.com` });
  }
  // Caio has an account but isn't a member of What's for dinner.
  for (const id of ["dora", "ana", "bruno"]) await membership.add(App.WhatsForDinner, id);
});

afterAll(async () => {
  await database.stop();
});

describe("members.list", () => {
  it("lists the app's members with their names, by name", async () => {
    const members = await callerFor(ANA).members.list({ app: App.WhatsForDinner });

    expect(members).toEqual([
      { id: "ana", name: "Ana Teste" },
      { id: "bruno", name: "Bruno Teste" },
      { id: "dora", name: "Dora Teste" },
    ]);
  });

  it("rejects a collaborator who is not a member of the app as FORBIDDEN", async () => {
    const caio: Viewer = { id: "caio", name: "Caio Teste", role: "member" };

    const error = await errorOf(callerFor(caio).members.list({ app: App.WhatsForDinner }));

    expect(error.code).toBe("FORBIDDEN");
  });

  it("rejects a call without a session as UNAUTHORIZED", async () => {
    const error = await errorOf(callerFor(null).members.list({ app: App.WhatsForDinner }));

    expect(error.code).toBe("UNAUTHORIZED");
  });
});
