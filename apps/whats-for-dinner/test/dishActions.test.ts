import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../src/server/api.ts";
import { rateDish, saveFedUp } from "../src/server/dishActions.ts";

const DISH_ID = "6f1c2d3e-4b5a-4c6d-8e7f-901234567890";

// A mocked tRPC client with only the procedures the actions use.
const clientWith = ({
  rate = () => Promise.resolve(undefined),
  setFedUp = () => Promise.resolve({ fedUpUntil: null }),
}: {
  rate?: (input: unknown) => Promise<unknown>;
  setFedUp?: (input: unknown) => Promise<unknown>;
}) =>
  ({
    dishes: { rate: { mutate: rate }, setFedUp: { mutate: setFedUp } },
  }) as unknown as Pick<ApiClient, "dishes">;

describe("rateDish (saving the viewer's score)", () => {
  it("saves the score for the dish through the API", async () => {
    const rate = vi.fn(() => Promise.resolve(undefined));

    const result = await rateDish(clientWith({ rate }), DISH_ID, { score: 7 }, vi.fn());

    expect(rate).toHaveBeenCalledExactlyOnceWith({ dishId: DISH_ID, score: 7 });
    expect(result).toEqual({ ok: true });
  });

  it.each([11, -1, 7.5, "7", null])(
    "refuses a score of %s without calling the API",
    async (score) => {
      const rate = vi.fn(() => Promise.resolve(undefined));

      const result = await rateDish(clientWith({ rate }), DISH_ID, { score }, vi.fn());

      expect(result).toEqual({ ok: false });
      expect(rate).not.toHaveBeenCalled();
    },
  );

  it("reports the error and returns a failure when the API call fails", async () => {
    const failure = new Error("fetch failed");
    const report = vi.fn();

    const result = await rateDish(
      clientWith({ rate: () => Promise.reject(failure) }),
      DISH_ID,
      { score: 3 },
      report,
    );

    expect(result).toEqual({ ok: false });
    expect(report).toHaveBeenCalledExactlyOnceWith(failure);
  });
});

describe("saveFedUp (marking the viewer Fed up)", () => {
  it("marks the viewer fed up and returns the mark's last day", async () => {
    const setFedUp = vi.fn(() => Promise.resolve({ fedUpUntil: "2026-12-22" }));

    const result = await saveFedUp(clientWith({ setFedUp }), DISH_ID, { fedUp: true }, vi.fn());

    expect(setFedUp).toHaveBeenCalledExactlyOnceWith({ dishId: DISH_ID, fedUp: true });
    expect(result).toEqual({ ok: true, until: "2026-12-22" });
  });

  it("undoes the mark", async () => {
    const setFedUp = vi.fn(() => Promise.resolve({ fedUpUntil: null }));

    const result = await saveFedUp(clientWith({ setFedUp }), DISH_ID, { fedUp: false }, vi.fn());

    expect(setFedUp).toHaveBeenCalledExactlyOnceWith({ dishId: DISH_ID, fedUp: false });
    expect(result).toEqual({ ok: true, until: null });
  });

  it("refuses anything but true or false without calling the API", async () => {
    const setFedUp = vi.fn(() => Promise.resolve({ fedUpUntil: null }));

    const result = await saveFedUp(clientWith({ setFedUp }), DISH_ID, { fedUp: "yes" }, vi.fn());

    expect(result).toEqual({ ok: false });
    expect(setFedUp).not.toHaveBeenCalled();
  });

  it("reports the error and returns a failure when the API call fails", async () => {
    const failure = new Error("fetch failed");
    const report = vi.fn();

    const result = await saveFedUp(
      clientWith({ setFedUp: () => Promise.reject(failure) }),
      DISH_ID,
      { fedUp: true },
      report,
    );

    expect(result).toEqual({ ok: false });
    expect(report).toHaveBeenCalledExactlyOnceWith(failure);
  });
});
