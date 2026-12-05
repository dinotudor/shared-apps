import type { CalendarDay } from "./calendarDay.ts";

// The dish types and values shared by the service, the repository and the router.

export type Ingredient = { id: string; name: string; quantity: string | null };

/** GLOSSARY: Fed up. A member's active mark on a dish, through its last day, `until`. */
export type FedUp = { userId: string; until: CalendarDay };

/** GLOSSARY: Score. One member's score on a dish. */
export type MemberScore = { userId: string; score: number };

/** How the members rated a dish, as the viewer sees it. */
export type DishRatings = {
  /** The viewer's Score; null when they haven't scored the dish. */
  viewerScore: number | null;
  /** GLOSSARY: Average score, unrounded; null when no member has scored the dish. */
  averageScore: number | null;
  /** The members fed up with the dish today, by their last fed up day, then user id. */
  fedUp: FedUp[];
};

/** GLOSSARY: Dish. `deletedAt` is set on a Deleted dish. */
export type Dish = DishRatings & {
  /** Every member's Score on the dish, by user id. Members who haven't scored it are left out. */
  scores: MemberScore[];
  id: string;
  name: string;
  instructions: string;
  ingredients: Ingredient[];
  /** Null once the creator's account is deleted. */
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  /**
   * GLOSSARY: Dish photo, at web size; null when the dish has none. A signed URL into
   * private storage, the same all through a few hours, so browsers can cache it.
   */
  photoUrl: string | null;
};

/** A dish in a list: enough for its card, without ingredients. */
export type DishSummary = Pick<
  Dish,
  "id" | "name" | "createdById" | "createdAt" | "updatedAt" | keyof DishRatings
> & {
  /** The Dish photo as a small square, signed like Dish.photoUrl; null when it has none. */
  thumbnailUrl: string | null;
};

/** A dish as stored: where its photo is, not yet the URLs to show it at. */
export type StoredDish = Omit<Dish, "photoUrl"> & { photoKey: string | null };
export type StoredDishSummary = Omit<DishSummary, "thumbnailUrl"> & { photoKey: string | null };

export const DishSort = {
  /** Newest first. */
  Recent: "recent",
  /** Highest Times cooked first. */
  MostCooked: "mostCooked",
  /** Highest average score first (#22). */
  BestScore: "bestScore",
} as const;
export type DishSort = (typeof DishSort)[keyof typeof DishSort];

export type DishQuery = {
  /** Part of the dish's name or of one of its ingredients' names, in any case. */
  search?: string;
  sort: DishSort;
};

export type NewIngredient = { name: string; quantity: string | null };

/** Valid input: the router has trimmed and checked it. */
export type NewDish = { name: string; instructions: string; ingredients: NewIngredient[] };

/** An ingredient in an edit: with the `id` of one the dish has, to keep it (docs/adr/0007). */
export type IngredientChange = NewIngredient & { id?: string | undefined };

/** Valid input, as for NewDish. Ingredient ids are distinct. */
export type DishChanges = { name: string; instructions: string; ingredients: IngredientChange[] };
