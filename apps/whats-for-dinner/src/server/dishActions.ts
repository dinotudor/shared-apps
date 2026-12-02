import type { FedUpResult } from "../dishes/model.ts";
import type { ApiClient } from "./api.ts";

type Report = (error: unknown) => void;

// Action input comes from the browser, so it is checked here, at the boundary, before it
// reaches the API (which checks it again).
const isScore = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 10;

const field = (input: unknown, name: string): unknown =>
  typeof input === "object" && input !== null
    ? (input as Record<string, unknown>)[name]
    : undefined;

/** Saves the viewer's Score for the dish: `{ score }`, a whole number from 0 to 10. */
export const rateDish = async (
  api: Pick<ApiClient, "dishes">,
  dishId: string,
  input: unknown,
  report: Report,
): Promise<{ ok: boolean }> => {
  const score = field(input, "score");
  if (!isScore(score)) return { ok: false };
  try {
    await api.dishes.rate.mutate({ dishId, score });
    return { ok: true };
  } catch (error) {
    report(error);
    return { ok: false };
  }
};

/** Marks the viewer Fed up with the dish, or undoes it: `{ fedUp }`, true or false. */
export const saveFedUp = async (
  api: Pick<ApiClient, "dishes">,
  dishId: string,
  input: unknown,
  report: Report,
): Promise<FedUpResult> => {
  const fedUp = field(input, "fedUp");
  if (typeof fedUp !== "boolean") return { ok: false };
  try {
    const { fedUpUntil } = await api.dishes.setFedUp.mutate({ dishId, fedUp });
    return { ok: true, until: fedUpUntil };
  } catch (error) {
    report(error);
    return { ok: false };
  }
};
