import { TRPCError } from "@trpc/server";
import { noPhotos } from "./noPhotos.ts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createCallerFactory, router, silentCallLogger } from "@shared-apps/api-core";
import type { Viewer } from "@shared-apps/auth";
import { createTestUser } from "@shared-apps/auth/testing";
import { startTestDatabase } from "@shared-apps/db/testing";
import type { TestDatabase } from "@shared-apps/db/testing";
import { createDishes, dishesRouter } from "../src/index.ts";
import type { Dishes } from "../src/index.ts";

let database: TestDatabase;
let dishes: Dishes;
// The clock the module reads. Reset before each test; tests about dates set their own.
const DEFAULT_NOW = new Date("2026-12-01T15:00:00Z");
let now = DEFAULT_NOW;

/** Calls the procedures as `viewer`, who is a member of What's for dinner unless told otherwise. */
const callerFor = (viewer: Viewer | null, { member = true } = {}) =>
  createCallerFactory(router({ dishes: dishesRouter(dishes) }))({
    viewer,
    isMemberOf: () => Promise.resolve(viewer !== null && member),
    log: silentCallLogger,
  });

const errorOf = async (call: Promise<unknown>) => {
  const error: unknown = await call.catch((caught: unknown) => caught);
  if (!(error instanceof TRPCError)) throw new Error(`expected a TRPCError, got ${String(error)}`);
  return error;
};

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

const ANA: Viewer = { id: "ana", name: "Ana Teste", role: "member" };
const BRUNO: Viewer = { id: "bruno", name: "Bruno Teste", role: "member" };
const CAIO: Viewer = { id: "caio", name: "Caio Teste", role: "member" };

beforeAll(async () => {
  database = await startTestDatabase();
  for (const { id, name } of [ANA, BRUNO, CAIO]) {
    await createTestUser(database.db, { id, name, email: `${id}@example.com` });
  }
  dishes = createDishes(database.db, {
    timeZone: "America/Sao_Paulo",
    now: () => now,
    ...noPhotos,
  });
});

beforeEach(() => {
  now = DEFAULT_NOW;
});

afterAll(async () => {
  await database.stop();
});

/** A new dish, so each test starts without scores or fed up marks. */
const newDish = async (name = "Feijoada") =>
  (await callerFor(ANA).dishes.create({ name, ingredients: [] })).id;

describe("scores", () => {
  it("show the viewer's own score as viewerScore", async () => {
    const id = await newDish();

    await callerFor(ANA).dishes.rate({ dishId: id, score: 8 });

    expect(await callerFor(ANA).dishes.get({ id })).toMatchObject({ viewerScore: 8 });
  });

  it("average the members' scores, leaving out members who haven't scored", async () => {
    const id = await newDish();
    await callerFor(ANA).dishes.rate({ dishId: id, score: 8 });
    await callerFor(BRUNO).dishes.rate({ dishId: id, score: 9 });

    // Caio, a member too, hasn't scored it: 8.5, not 17 / 3.
    expect(await callerFor(CAIO).dishes.get({ id })).toMatchObject({
      viewerScore: null,
      averageScore: 8.5,
    });
  });

  it("count a score of 0 in the average", async () => {
    const id = await newDish();
    await callerFor(ANA).dishes.rate({ dishId: id, score: 6 });
    await callerFor(BRUNO).dishes.rate({ dishId: id, score: 0 });

    expect(await callerFor(ANA).dishes.get({ id })).toMatchObject({ averageScore: 3 });
  });

  it("have no average when no member has scored the dish", async () => {
    const id = await newDish();

    expect(await callerFor(ANA).dishes.get({ id })).toMatchObject({
      viewerScore: null,
      averageScore: null,
    });
  });

  it("keep one score per member: scoring again replaces the earlier score", async () => {
    const id = await newDish();
    await callerFor(ANA).dishes.rate({ dishId: id, score: 2 });
    await callerFor(BRUNO).dishes.rate({ dishId: id, score: 10 });

    await callerFor(ANA).dishes.rate({ dishId: id, score: 6 });

    expect(await callerFor(ANA).dishes.get({ id })).toMatchObject({
      viewerScore: 6,
      averageScore: 8,
    });
  });

  it("show each member their own score", async () => {
    const id = await newDish();
    await callerFor(ANA).dishes.rate({ dishId: id, score: 3 });
    await callerFor(BRUNO).dishes.rate({ dishId: id, score: 7 });

    expect((await callerFor(BRUNO).dishes.get({ id })).viewerScore).toBe(7);
  });

  it("list every member's score on the dish, leaving out members who are only fed up", async () => {
    const id = await newDish();
    await callerFor(BRUNO).dishes.rate({ dishId: id, score: 0 });
    await callerFor(ANA).dishes.rate({ dishId: id, score: 9 });
    await callerFor(CAIO).dishes.setFedUp({ dishId: id, fedUp: true });

    const { scores } = await callerFor(CAIO).dishes.get({ id });

    // In user id order, so the same dish always reads the same.
    expect(scores).toEqual([
      { userId: "ana", score: 9 },
      { userId: "bruno", score: 0 },
    ]);
  });

  it("list no scores for a dish nobody has scored", async () => {
    const id = await newDish();

    expect((await callerFor(ANA).dishes.get({ id })).scores).toEqual([]);
  });

  it("show the viewer's score and the average in the list too", async () => {
    const id = await newDish("Escondidinho");
    await callerFor(ANA).dishes.rate({ dishId: id, score: 4 });
    await callerFor(BRUNO).dishes.rate({ dishId: id, score: 9 });

    const listed = (await callerFor(BRUNO).dishes.list({ search: "Escondidinho" })).at(0);

    expect(listed).toMatchObject({ id, viewerScore: 9, averageScore: 6.5 });
  });

  it("sort the list by best score: highest average first, unscored dishes last by name", async () => {
    const [tortaA, tortaB] = [await newDish("Torta A"), await newDish("Torta B")];
    await newDish("Torta D");
    await newDish("Torta C");
    await callerFor(ANA).dishes.rate({ dishId: tortaA, score: 6 });
    await callerFor(ANA).dishes.rate({ dishId: tortaB, score: 9 });
    await callerFor(BRUNO).dishes.rate({ dishId: tortaB, score: 10 });

    const listed = await callerFor(ANA).dishes.list({ search: "Torta", sort: "bestScore" });

    expect(listed.map((dish) => dish.name)).toEqual(["Torta B", "Torta A", "Torta C", "Torta D"]);
  });

  it.each([11, -1, 7.5])("reject a score of %s as BAD_REQUEST", async (score) => {
    const id = await newDish();

    expect((await errorOf(callerFor(ANA).dishes.rate({ dishId: id, score }))).code).toBe(
      "BAD_REQUEST",
    );
  });

  it("reject scoring a Deleted dish as NOT_FOUND", async () => {
    const id = await newDish();
    await callerFor(ANA).dishes.delete({ id });

    const error = await errorOf(callerFor(ANA).dishes.rate({ dishId: id, score: 5 }));

    expect(error.code).toBe("NOT_FOUND");
  });

  it("reject scoring a dish that doesn't exist as NOT_FOUND", async () => {
    const error = await errorOf(callerFor(ANA).dishes.rate({ dishId: UNKNOWN_ID, score: 5 }));

    expect(error.code).toBe("NOT_FOUND");
  });

  it("reject scoring without a session as UNAUTHORIZED", async () => {
    const id = await newDish();

    const error = await errorOf(callerFor(null).dishes.rate({ dishId: id, score: 5 }));

    expect(error.code).toBe("UNAUTHORIZED");
  });

  it("reject scoring by a collaborator who is not a member as FORBIDDEN", async () => {
    const id = await newDish();

    const error = await errorOf(
      callerFor(ANA, { member: false }).dishes.rate({ dishId: id, score: 5 }),
    );

    expect(error.code).toBe("FORBIDDEN");
  });
});

describe("fed up", () => {
  it("lasts until 21 days after today in What's for dinner's time zone", async () => {
    const id = await newDish();
    // 23:59 on 1 December in São Paulo, already the 2nd in UTC.
    now = new Date("2026-12-02T02:59:00Z");

    const result = await callerFor(ANA).dishes.setFedUp({ dishId: id, fedUp: true });

    expect(result).toEqual({ fedUpUntil: "2026-12-22" });
    expect((await callerFor(BRUNO).dishes.get({ id })).fedUp).toEqual([
      { userId: "ana", until: "2026-12-22" },
    ]);
  });

  it("starts from the next day once it is midnight in What's for dinner's time zone", async () => {
    const id = await newDish();
    // 00:00 on 2 December in São Paulo.
    now = new Date("2026-12-02T03:00:00Z");

    expect(await callerFor(ANA).dishes.setFedUp({ dishId: id, fedUp: true })).toEqual({
      fedUpUntil: "2026-12-23",
    });
  });

  it("is still listed on its last day and gone the day after, at midnight in What's for dinner's time zone", async () => {
    const id = await newDish();
    now = new Date("2026-12-01T15:00:00Z");
    await callerFor(ANA).dishes.setFedUp({ dishId: id, fedUp: true }); // through 2026-12-22

    // 23:59 on the 22nd in São Paulo.
    now = new Date("2026-12-23T02:59:00Z");
    expect((await callerFor(BRUNO).dishes.get({ id })).fedUp).toEqual([
      { userId: "ana", until: "2026-12-22" },
    ]);

    // 00:00 on the 23rd in São Paulo.
    now = new Date("2026-12-23T03:00:00Z");
    expect((await callerFor(BRUNO).dishes.get({ id })).fedUp).toEqual([]);
  });

  it("is cleared when the member undoes it", async () => {
    const id = await newDish();
    now = new Date("2026-12-01T15:00:00Z");
    await callerFor(ANA).dishes.setFedUp({ dishId: id, fedUp: true });

    const result = await callerFor(ANA).dishes.setFedUp({ dishId: id, fedUp: false });

    expect(result).toEqual({ fedUpUntil: null });
    expect((await callerFor(ANA).dishes.get({ id })).fedUp).toEqual([]);
  });

  it("can be undone by a member who was never fed up", async () => {
    const id = await newDish();

    expect(await callerFor(ANA).dishes.setFedUp({ dishId: id, fedUp: false })).toEqual({
      fedUpUntil: null,
    });
  });

  it("leaves the member's score as it was", async () => {
    const id = await newDish();
    now = new Date("2026-12-01T15:00:00Z");
    await callerFor(ANA).dishes.rate({ dishId: id, score: 9 });

    await callerFor(ANA).dishes.setFedUp({ dishId: id, fedUp: true });
    await callerFor(ANA).dishes.setFedUp({ dishId: id, fedUp: false });

    expect(await callerFor(ANA).dishes.get({ id })).toMatchObject({
      viewerScore: 9,
      averageScore: 9,
    });
  });

  it("doesn't count in the average for a member who never scored the dish", async () => {
    const id = await newDish();
    now = new Date("2026-12-01T15:00:00Z");
    await callerFor(ANA).dishes.rate({ dishId: id, score: 7 });

    await callerFor(BRUNO).dishes.setFedUp({ dishId: id, fedUp: true });

    expect(await callerFor(BRUNO).dishes.get({ id })).toMatchObject({
      viewerScore: null,
      averageScore: 7,
    });
  });

  it("lists every fed up member, in the list too", async () => {
    const id = await newDish("Rabada");
    now = new Date("2026-12-01T15:00:00Z");
    await callerFor(BRUNO).dishes.setFedUp({ dishId: id, fedUp: true });
    now = new Date("2026-12-03T15:00:00Z");
    await callerFor(ANA).dishes.setFedUp({ dishId: id, fedUp: true });

    const listed = (await callerFor(CAIO).dishes.list({ search: "Rabada" })).at(0);

    expect(listed?.fedUp).toEqual([
      { userId: "bruno", until: "2026-12-22" },
      { userId: "ana", until: "2026-12-24" },
    ]);
  });

  it("rejects a Deleted dish as NOT_FOUND", async () => {
    const id = await newDish();
    await callerFor(ANA).dishes.delete({ id });

    const error = await errorOf(callerFor(ANA).dishes.setFedUp({ dishId: id, fedUp: true }));

    expect(error.code).toBe("NOT_FOUND");
  });

  it("rejects a dish that doesn't exist as NOT_FOUND", async () => {
    const error = await errorOf(
      callerFor(ANA).dishes.setFedUp({ dishId: UNKNOWN_ID, fedUp: true }),
    );

    expect(error.code).toBe("NOT_FOUND");
  });

  it("rejects a call without a session as UNAUTHORIZED", async () => {
    const id = await newDish();

    const error = await errorOf(callerFor(null).dishes.setFedUp({ dishId: id, fedUp: true }));

    expect(error.code).toBe("UNAUTHORIZED");
  });

  it("rejects a collaborator who is not a member as FORBIDDEN", async () => {
    const id = await newDish();

    const error = await errorOf(
      callerFor(ANA, { member: false }).dishes.setFedUp({ dishId: id, fedUp: true }),
    );

    expect(error.code).toBe("FORBIDDEN");
  });
});
