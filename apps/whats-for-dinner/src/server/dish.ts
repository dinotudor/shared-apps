import { TRPCClientError } from "@trpc/client";
import type { DishDetail, DishPage, MemberRating } from "../dishes/model.ts";
import type { ApiClient } from "./api.ts";

type MembersInput = Parameters<ApiClient["members"]["list"]["query"]>[0];
type Dish = Awaited<ReturnType<ApiClient["dishes"]["get"]["query"]>>;

/** This app's id in the API (`App.WhatsForDinner` in api-core, a value the frontend can't import). */
const APP = "whats-for-dinner" satisfies MembersInput["app"];

// Dish ids are UUIDs. Anything else in the URL can't be a dish, and the API would reject it
// as a bad request rather than say it doesn't exist.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The API's domain code for a dish that doesn't exist or is deleted (DishNotFoundError). */
const isDishNotFound = (error: unknown): boolean =>
  error instanceof TRPCClientError &&
  (error.data as { domainCode?: unknown } | undefined)?.domainCode === "dish_not_found";

/** Named members first, by name, then anyone who is no longer a member. */
const byName = (a: MemberRating, b: MemberRating): number => {
  if (a.name === null || b.name === null) return a.name === null ? (b.name === null ? 0 : 1) : -1;
  return a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId);
};

/** Everyone but the viewer who scored the dish or is fed up with it. */
const otherMembersOf = (
  dish: Dish,
  viewerId: string,
  names: Map<string, string>,
): MemberRating[] => {
  const members = new Map<string, MemberRating>();
  const entry = (userId: string): MemberRating => {
    const found = members.get(userId);
    if (found) return found;
    const created = { userId, name: names.get(userId) ?? null, score: null, fedUp: false };
    members.set(userId, created);
    return created;
  };
  for (const { userId, score } of dish.scores) {
    if (userId !== viewerId) entry(userId).score = score;
  }
  for (const { userId } of dish.fedUp) {
    if (userId !== viewerId) entry(userId).fedUp = true;
  }
  return [...members.values()].sort(byName);
};

const detailOf = (dish: Dish, viewerId: string, names: Map<string, string>): DishDetail => ({
  id: dish.id,
  name: dish.name,
  createdBy: dish.createdById === null ? null : (names.get(dish.createdById) ?? null),
  // STUB(#23): photos come with object storage.
  photoUrl: null,
  ingredients: dish.ingredients,
  instructions: dish.instructions,
  averageScore: dish.averageScore,
  viewerScore: dish.viewerScore,
  viewerFedUpUntil: dish.fedUp.find(({ userId }) => userId === viewerId)?.until ?? null,
  otherMembers: otherMembersOf(dish, viewerId, names),
});

/**
 * The Dish page's data: the dish, with member names in place of user ids. A dish that
 * doesn't exist is `notFound`; any other failure is `error`, and goes to `report` for
 * the server log.
 */
export const loadDish = async (
  api: Pick<ApiClient, "dishes" | "members">,
  id: string,
  viewerId: string,
  report: (error: unknown) => void,
): Promise<DishPage> => {
  if (!UUID.test(id)) return { ok: false, reason: "notFound" };
  try {
    const [dish, members] = await Promise.all([
      api.dishes.get.query({ id }),
      api.members.list.query({ app: APP }),
    ]);
    const names = new Map(members.map((member) => [member.id, member.name]));
    return { ok: true, dish: detailOf(dish, viewerId, names) };
  } catch (error) {
    if (isDishNotFound(error)) return { ok: false, reason: "notFound" };
    report(error);
    return { ok: false, reason: "error" };
  }
};
