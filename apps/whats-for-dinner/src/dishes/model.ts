import type { ApiClient } from "../server/api.ts";

// Types only from the API (playbook ADR 0006): the frontend never imports module code.
type ListInput = Extract<Parameters<ApiClient["dishes"]["list"]["query"]>[0], object>;
type ApiDishSort = NonNullable<ListInput["sort"]>;

/** The three orders the Dishes page offers, in the order its chips show them. */
export const DISH_SORTS = ["mostCooked", "bestScore", "recent"] as const satisfies ApiDishSort[];
export type DishSort = (typeof DISH_SORTS)[number];

/** Wireframe 4 opens on "Most cooked". */
export const DEFAULT_DISH_SORT: DishSort = "mostCooked";

/** What the Dishes page shows: the search as typed (empty for none) and the order. */
export type DishListQuery = { search: string; sort: DishSort };

/**
 * GLOSSARY: Times cooked, Score, Average score and Fed up (brief 3.2), as a dish card
 * shows them. The API doesn't return these yet: #22 adds them.
 */
export type DishRatings = {
  timesCooked: number;
  /** GLOSSARY: Average score. Null when no member has scored the dish. */
  averageScore: number | null;
  /** The viewer's Score, 0 to 10. Null when they haven't scored the dish. */
  viewerScore: number | null;
  /** Names of the members who are Fed up with the dish now. */
  fedUp: string[];
};

/** One card on the Dishes page. */
export type DishListItem = {
  id: string;
  name: string;
  /** Null until #22 adds ratings to the API. */
  ratings: DishRatings | null;
  /** The Dish photo's square thumbnail; null for a dish without one. */
  photoUrl: string | null;
};

/** What the Dishes page loader returns: the query it ran, and the dishes or a failure. */
export type DishesPage = {
  query: DishListQuery;
  result: { ok: true; dishes: DishListItem[] } | { ok: false };
};

/**
 * Another member's line under "Family scores" on the Dish page: their Score, whether they
 * are Fed up, or both.
 */
export type MemberRating = {
  userId: string;
  /** Null for someone who is no longer a member: the API has no name for them. */
  name: string | null;
  score: number | null;
  fedUp: boolean;
};

/** What the Dish page shows (wireframe 5). */
export type DishDetail = {
  id: string;
  name: string;
  /** The name of the member who saved the dish; null once they are no longer a member. */
  createdBy: string | null;
  /** The Dish photo at web size; null for a dish without one. */
  photoUrl: string | null;
  ingredients: { id: string; name: string; quantity: string | null }[];
  instructions: string;
  /** GLOSSARY: Average score. Null when no member has scored the dish. */
  averageScore: number | null;
  /** The viewer's Score, 0 to 10. Null when they haven't scored the dish. */
  viewerScore: number | null;
  /** The last day the viewer is Fed up with the dish (YYYY-MM-DD); null when they aren't. */
  viewerFedUpUntil: string | null;
  /** The other members who scored the dish or are Fed up with it, by name. */
  otherMembers: MemberRating[];
};

/** What the Dish page loader returns. */
export type DishPage = { ok: true; dish: DishDetail } | { ok: false; reason: "notFound" | "error" };

/** What saving a Fed up mark returns: its last day (YYYY-MM-DD), or null once undone. */
export type FedUpResult = { ok: true; until: string | null } | { ok: false };
