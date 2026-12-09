import { TRPCClientError } from "@trpc/client";
import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../src/server/api.ts";
import { loadDish } from "../src/server/dish.ts";

const DISH_ID = "6f1c2d3e-4b5a-4c6d-8e7f-901234567890";
const VIEWER = "user-dora";

const MEMBERS = [
  { id: "user-ana", name: "Ana" },
  { id: "user-bruno", name: "Bruno" },
  { id: "user-caio", name: "Caio" },
  { id: VIEWER, name: "Dora" },
];

type Dish = Awaited<ReturnType<ApiClient["dishes"]["get"]["query"]>>;

const dish = (changes: Partial<Dish> = {}) => ({
  id: DISH_ID,
  name: "Lasanha de berinjela",
  instructions: "Grelhe a berinjela.",
  ingredients: [{ id: "i1", name: "Berinjela", quantity: "2" }],
  createdById: "user-ana",
  createdAt: "2026-11-20T18:00:00.000Z",
  updatedAt: "2026-11-20T18:00:00.000Z",
  deletedAt: null,
  viewerScore: null,
  averageScore: null,
  fedUp: [],
  scores: [],
  photoUrl: null,
  ...changes,
});

// A mocked tRPC client with only the procedures the loader uses.
const clientWith = ({
  get = () => Promise.resolve(dish()),
  members = () => Promise.resolve(MEMBERS),
}: {
  get?: (input: unknown) => Promise<unknown>;
  members?: (input: unknown) => Promise<unknown>;
} = {}) =>
  ({
    dishes: { get: { query: get } },
    members: { list: { query: members } },
  }) as unknown as Pick<ApiClient, "dishes" | "members">;

const notFound = () =>
  TRPCClientError.from({
    error: {
      code: -32004,
      message: "Not found",
      data: { code: "NOT_FOUND", httpStatus: 404, domainCode: "dish_not_found" },
    },
  });

describe("loadDish (Dish page loader)", () => {
  it("asks the API for the dish in the URL and the app's members", async () => {
    const get = vi.fn(() => Promise.resolve(dish()));
    const members = vi.fn(() => Promise.resolve(MEMBERS));

    await loadDish(clientWith({ get, members }), DISH_ID, VIEWER, vi.fn());

    expect(get).toHaveBeenCalledExactlyOnceWith({ id: DISH_ID });
    expect(members).toHaveBeenCalledExactlyOnceWith({ app: "whats-for-dinner" });
  });

  it("returns the dish with its creator's name, ingredients and instructions", async () => {
    const page = await loadDish(clientWith(), DISH_ID, VIEWER, vi.fn());

    expect(page).toMatchObject({
      ok: true,
      dish: {
        id: DISH_ID,
        name: "Lasanha de berinjela",
        createdBy: "Ana",
        instructions: "Grelhe a berinjela.",
        ingredients: [{ id: "i1", name: "Berinjela", quantity: "2" }],
        photoUrl: null,
      },
    });
  });

  it("gives the dish's photo at web size", async () => {
    const photoUrl = "https://storage.example.com/dishes/a/p/full.webp?X-Amz-Signature=b";

    const page = await loadDish(
      clientWith({ get: () => Promise.resolve(dish({ photoUrl })) }),
      DISH_ID,
      VIEWER,
      vi.fn(),
    );

    expect(page.ok && page.dish.photoUrl).toBe(photoUrl);
  });

  it("has no creator name when the creator is no longer a member", async () => {
    const page = await loadDish(
      clientWith({ get: () => Promise.resolve(dish({ createdById: null })) }),
      DISH_ID,
      VIEWER,
      vi.fn(),
    );

    expect(page.ok && page.dish.createdBy).toBeNull();
  });

  it("gives the viewer's score, the average and the day the viewer's fed up mark ends", async () => {
    const page = await loadDish(
      clientWith({
        get: () =>
          Promise.resolve(
            dish({
              viewerScore: 8,
              averageScore: 8.5,
              fedUp: [{ userId: VIEWER, until: "2026-12-22" }],
            }),
          ),
      }),
      DISH_ID,
      VIEWER,
      vi.fn(),
    );

    expect(page).toMatchObject({
      ok: true,
      dish: { viewerScore: 8, averageScore: 8.5, viewerFedUpUntil: "2026-12-22" },
    });
  });

  it("lists the other members who scored the dish or are fed up, by name, with their names", async () => {
    const page = await loadDish(
      clientWith({
        get: () =>
          Promise.resolve(
            dish({
              scores: [
                { userId: "user-caio", score: 3 },
                { userId: "user-ana", score: 9 },
                { userId: VIEWER, score: 8 },
              ],
              fedUp: [
                { userId: "user-bruno", until: "2026-12-10" },
                { userId: "user-caio", until: "2026-12-12" },
              ],
            }),
          ),
      }),
      DISH_ID,
      VIEWER,
      vi.fn(),
    );

    // The viewer is left out: the page shows them as "You", from viewerScore.
    expect(page.ok && page.dish.otherMembers).toEqual([
      { userId: "user-ana", name: "Ana", score: 9, fedUp: false },
      { userId: "user-bruno", name: "Bruno", score: null, fedUp: true },
      { userId: "user-caio", name: "Caio", score: 3, fedUp: true },
    ]);
  });

  it("lists someone who is no longer a member without a name, after everyone else", async () => {
    const page = await loadDish(
      clientWith({
        get: () =>
          Promise.resolve(
            dish({
              scores: [
                { userId: "user-gone", score: 5 },
                { userId: "user-bruno", score: 7 },
              ],
            }),
          ),
      }),
      DISH_ID,
      VIEWER,
      vi.fn(),
    );

    expect(page.ok && page.dish.otherMembers).toEqual([
      { userId: "user-bruno", name: "Bruno", score: 7, fedUp: false },
      { userId: "user-gone", name: null, score: 5, fedUp: false },
    ]);
  });

  it("returns not found when the API has no such dish, without reporting an error", async () => {
    const report = vi.fn();

    const page = await loadDish(
      clientWith({ get: () => Promise.reject(notFound()) }),
      DISH_ID,
      VIEWER,
      report,
    );

    expect(page).toEqual({ ok: false, reason: "notFound" });
    expect(report).not.toHaveBeenCalled();
  });

  it("returns not found for an id that can't be a dish's, without asking the API", async () => {
    const get = vi.fn(() => Promise.resolve(dish()));

    const page = await loadDish(clientWith({ get }), "lasanha", VIEWER, vi.fn());

    expect(page).toEqual({ ok: false, reason: "notFound" });
    expect(get).not.toHaveBeenCalled();
  });

  it("reports the error and returns a failure when a call fails", async () => {
    const failure = new Error("fetch failed");
    const report = vi.fn();

    const page = await loadDish(
      clientWith({ members: () => Promise.reject(failure) }),
      DISH_ID,
      VIEWER,
      report,
    );

    expect(page).toEqual({ ok: false, reason: "error" });
    expect(report).toHaveBeenCalledExactlyOnceWith(failure);
  });
});
