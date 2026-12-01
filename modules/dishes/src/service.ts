import type { Database } from "@shared-apps/db";
import { addDays, todayIn } from "./calendarDay.ts";
import type { CalendarDay } from "./calendarDay.ts";
import { DishNotFoundError, UnknownIngredientError } from "./errors.ts";
import type { Dish, DishChanges, DishQuery, DishSummary, NewDish } from "./model.ts";
import {
  findDish,
  insertDish,
  listDishes,
  markDishDeleted,
  saveFedUpUntil,
  updateDish,
  upsertScore,
} from "./repository.ts";

export type Dishes = {
  /**
   * Every dish that isn't deleted and matches the search, in the order asked for, with its
   * ratings as `viewerId` sees them.
   */
  list: (viewerId: string, query: DishQuery) => Promise<DishSummary[]>;
  /** Records a new dish, created by `createdById`. Ingredients keep the order given. */
  create: (createdById: string, input: NewDish) => Promise<{ id: string }>;
  /**
   * The dish with its ingredients in order and its ratings as `viewerId` sees them. A Deleted dish is returned only with
   * `includeDeleted` (history, such as a past meal); otherwise it is DishNotFoundError.
   */
  get: (viewerId: string, id: string, options?: { includeDeleted?: boolean }) => Promise<Dish>;
  /**
   * Replaces the dish's name, instructions and ingredient list. The stored list becomes
   * exactly `changes.ingredients`, in order. Throws DishNotFoundError for a deleted or
   * unknown dish, and UnknownIngredientError (changing nothing) for an ingredient id the
   * dish doesn't have.
   */
  update: (id: string, changes: DishChanges) => Promise<void>;
  /**
   * Makes it a Deleted dish: hidden from lists and pickers, kept for history. Throws
   * DishNotFoundError when it is deleted already, like every other operation on it.
   */
  delete: (id: string) => Promise<void>;
  /**
   * Sets `userId`'s Score for the dish, 0 to 10, replacing their earlier one. Throws
   * DishNotFoundError for a deleted or unknown dish.
   */
  rate: (userId: string, dishId: string, score: number) => Promise<void>;
  /**
   * Marks `userId` Fed up with the dish from today through FED_UP_DAYS days later, in the
   * What's for dinner's time zone, or clears the mark. Returns that last day, or null once
   * cleared. Throws DishNotFoundError for a deleted or unknown dish.
   */
  setFedUp: (
    userId: string,
    dishId: string,
    fedUp: boolean,
  ) => Promise<{ fedUpUntil: CalendarDay | null }>;
};

/** How long a Fed up mark lasts: it is active through today plus this many days. */
export const FED_UP_DAYS = 21;

/** What the module needs from the API's configuration. */
export type DishesConfig = {
  /** What's for dinner's time zone, an IANA name: what Today is (brief D1). */
  timeZone: string;
  /** The clock. Tests set it; the API uses the real one. */
  now?: () => Date;
};

export const createDishes = (
  db: Database,
  { timeZone, now = () => new Date() }: DishesConfig,
): Dishes => {
  const today = () => todayIn(timeZone, now());
  return {
    list: (viewerId, query) => listDishes(db, { viewerId, today: today() }, query),
    create: async (createdById, input) => ({ id: await insertDish(db, createdById, input) }),
    get: async (viewerId, id, { includeDeleted = false } = {}) => {
      const found = await findDish(db, { viewerId, today: today() }, id);
      if (!found || (found.deletedAt && !includeDeleted)) throw new DishNotFoundError();
      return found;
    },
    update: async (id, changes) => {
      const result = await updateDish(db, id, changes);
      if (result === "not-found") throw new DishNotFoundError();
      if (result === "unknown-ingredient") throw new UnknownIngredientError();
    },
    delete: async (id) => {
      if (!(await markDishDeleted(db, id))) throw new DishNotFoundError();
    },
    rate: async (userId, dishId, score) => {
      if (!(await upsertScore(db, dishId, userId, score))) throw new DishNotFoundError();
    },
    setFedUp: async (userId, dishId, fedUp) => {
      const fedUpUntil = fedUp ? addDays(today(), FED_UP_DAYS) : null;
      if (!(await saveFedUpUntil(db, dishId, userId, fedUpUntil))) throw new DishNotFoundError();
      return { fedUpUntil };
    },
  };
};
