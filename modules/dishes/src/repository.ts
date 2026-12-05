import {
  and,
  asc,
  desc,
  eq,
  exists,
  getTableColumns,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import type { AnyColumn } from "drizzle-orm";
import type { Database } from "@shared-apps/db";
import type { CalendarDay } from "./calendarDay.ts";
import { dish, ingredient, rating } from "./schema.ts";
import { DishSort } from "./model.ts";
import type {
  DishChanges,
  DishQuery,
  FedUp,
  NewDish,
  StoredDish,
  StoredDishSummary,
} from "./model.ts";

/**
 * One row per rated dish: what the list and the dish page show about its ratings. A
 * subquery, so the list can sort by it and both read the same numbers. `today` is the
 * Today in What's for dinner's time zone.
 */
const ratingsOf = (db: Database, viewerId: string, today: CalendarDay) =>
  db
    .select({
      dishId: rating.dishId,
      viewerScore: sql<
        number | null
      >`max(${rating.score}) filter (where ${rating.userId} = ${viewerId})`.as("viewer_score"),
      // avg() skips nulls, so a member who is only fed up isn't counted. float8, because pg
      // returns numeric as a string.
      averageScore: sql<number | null>`avg(${rating.score})::float8`.as("average_score"),
      // A fed up mark is active through its last day, so it needs no job to clear it.
      fedUp: sql<FedUp[] | null>`json_agg(
          json_build_object('userId', ${rating.userId}, 'until', ${rating.fedUpUntil})
          order by ${rating.fedUpUntil}, ${rating.userId}
        ) filter (where ${rating.fedUpUntil} >= ${today}::date)`.as("fed_up"),
    })
    .from(rating)
    .groupBy(rating.dishId)
    .as("ratings");

export const insertDish = (db: Database, createdById: string, input: NewDish): Promise<string> =>
  db.transaction(async (tx) => {
    // One row in, one row back.
    const [row] = await tx
      .insert(dish)
      .values({ name: input.name, instructions: input.instructions, createdById })
      .returning({ id: dish.id });
    if (input.ingredients.length > 0) {
      await tx.insert(ingredient).values(
        input.ingredients.map(({ name, quantity }, position) => ({
          dishId: row.id,
          name,
          quantity,
          position,
        })),
      );
    }
    return row.id;
  });

/** Whose ratings view to read, and on which day: Today. */
export type RatingView = { viewerId: string; today: CalendarDay };

/** The DishRatings columns, for a dish that has no rating row too. */
const ratingColumns = (ratings: ReturnType<typeof ratingsOf>) => ({
  viewerScore: ratings.viewerScore,
  averageScore: ratings.averageScore,
  fedUp: sql<FedUp[]>`coalesce(${ratings.fedUp}, '[]'::json)`,
});

/** The dish with its ingredients in order, deleted or not; null when there is no such dish. */
export const findDish = async (
  db: Database,
  { viewerId, today }: RatingView,
  id: string,
): Promise<StoredDish | null> => {
  const ratings = ratingsOf(db, viewerId, today);
  const row = (
    await db
      .select({
        ...getTableColumns(dish),
        ...ratingColumns(ratings),
      })
      .from(dish)
      .leftJoin(ratings, eq(ratings.dishId, dish.id))
      .where(eq(dish.id, id))
  ).at(0);
  if (!row) return null;
  const ingredients = await db
    .select({ id: ingredient.id, name: ingredient.name, quantity: ingredient.quantity })
    .from(ingredient)
    .where(eq(ingredient.dishId, id))
    .orderBy(asc(ingredient.position));
  const scores = await db
    .select({ userId: rating.userId, score: sql<number>`${rating.score}` })
    .from(rating)
    // A row with no score is a member who is only fed up.
    .where(and(eq(rating.dishId, id), isNotNull(rating.score)))
    .orderBy(asc(rating.userId));
  return { ...row, ingredients, scores };
};

/** Marks a dish deleted. Returns false when there is no such dish, or it is deleted already. */
export const markDishDeleted = async (db: Database, id: string): Promise<boolean> => {
  const rows = await db
    .update(dish)
    // The database's clock, as for createdAt and updatedAt.
    .set({ deletedAt: sql`now()` })
    .where(and(eq(dish.id, id), isNull(dish.deletedAt)))
    .returning({ id: dish.id });
  return rows.length > 0;
};

/** `%` and `_` are wildcards in ILIKE, and a backslash escapes them: a search for "100%" means it. */
const containing = (text: string) => `%${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

/**
 * `text` contains the pattern, ignoring case and accents: "feijao" finds "Feijão". Schema-
 * qualified, so it doesn't depend on the connection's search_path (migration 0003).
 */
const matches = (text: AnyColumn, pattern: string) =>
  sql`public.unaccent(${text}) ilike public.unaccent(${pattern})`;

/** The list's ORDER BY. Ties fall back to the name, then the id, so the order is stable. */
const orderFor = (sort: DishSort, ratings: ReturnType<typeof ratingsOf>) => {
  const byName = [asc(dish.name), asc(dish.id)];
  switch (sort) {
    case DishSort.Recent:
      return [desc(dish.createdAt), asc(dish.id)];
    case DishSort.BestScore:
      // Dishes nobody has scored have no average: they go last.
      return [sql`${ratings.averageScore} desc nulls last`, ...byName];
    case DishSort.MostCooked:
      // Times cooked doesn't exist yet (E3), so every dish ties on it.
      return byName;
  }
};

/** Dishes that aren't deleted, matching the search on their name or an ingredient's name. */
export const listDishes = (
  db: Database,
  { viewerId, today }: RatingView,
  { search, sort }: DishQuery,
): Promise<StoredDishSummary[]> => {
  const ratings = ratingsOf(db, viewerId, today);
  const pattern = search ? containing(search) : null;
  const found = pattern
    ? or(
        matches(dish.name, pattern),
        exists(
          db
            .select({ id: ingredient.id })
            .from(ingredient)
            .where(and(eq(ingredient.dishId, dish.id), matches(ingredient.name, pattern))),
        ),
      )
    : undefined;
  return db
    .select({
      id: dish.id,
      name: dish.name,
      createdById: dish.createdById,
      createdAt: dish.createdAt,
      updatedAt: dish.updatedAt,
      photoKey: dish.photoKey,
      ...ratingColumns(ratings),
    })
    .from(dish)
    .leftJoin(ratings, eq(ratings.dishId, dish.id))
    .where(and(isNull(dish.deletedAt), found))
    .orderBy(...orderFor(sort, ratings));
};

/**
 * Sets `userId`'s Score for the dish, replacing any earlier one (brief D4). Returns false
 * when there is no such dish or it is deleted.
 */
export const upsertScore = async (
  db: Database,
  dishId: string,
  userId: string,
  score: number,
): Promise<boolean> => {
  if (!(await isLiveDish(db, dishId))) return false;
  await db
    .insert(rating)
    .values({ dishId, userId, score })
    .onConflictDoUpdate({
      target: [rating.dishId, rating.userId],
      set: { score, updatedAt: sql`now()` },
    });
  return true;
};

/**
 * Sets the last day `userId` is fed up with the dish, or clears it with
 * null. Returns false when there is no such dish or it is deleted.
 */
export const saveFedUpUntil = async (
  db: Database,
  dishId: string,
  userId: string,
  until: CalendarDay | null,
): Promise<boolean> => {
  if (!(await isLiveDish(db, dishId))) return false;
  if (until === null) {
    // Nothing to clear when the member has no rating row: no need to add an empty one.
    await db
      .update(rating)
      .set({ fedUpUntil: null, updatedAt: sql`now()` })
      .where(and(eq(rating.dishId, dishId), eq(rating.userId, userId)));
  } else {
    await db
      .insert(rating)
      .values({ dishId, userId, fedUpUntil: until })
      .onConflictDoUpdate({
        target: [rating.dishId, rating.userId],
        set: { fedUpUntil: until, updatedAt: sql`now()` },
      });
  }
  return true;
};

/**
 * Sets the dish's photo key, or clears it with null, and returns the key it had. Null when
 * there is no such dish or it is deleted.
 */
export const replacePhotoKey = (
  db: Database,
  id: string,
  photoKey: string | null,
): Promise<{ previousKey: string | null } | null> =>
  db.transaction(async (tx) => {
    // Locks the row, so two uploads at once each see the key the other replaced.
    const current = (
      await tx
        .select({ photoKey: dish.photoKey })
        .from(dish)
        .where(and(eq(dish.id, id), isNull(dish.deletedAt)))
        .for("update")
    ).at(0);
    if (!current) return null;
    await tx
      .update(dish)
      .set({ photoKey, updatedAt: sql`now()` })
      .where(eq(dish.id, id));
    return { previousKey: current.photoKey };
  });

/** A dish with this id exists and isn't deleted. */
export const isLiveDish = async (db: Database, id: string) =>
  (
    await db
      .select({ id: dish.id })
      .from(dish)
      .where(and(eq(dish.id, id), isNull(dish.deletedAt)))
  ).length > 0;

export type UpdateResult = "updated" | "not-found" | "unknown-ingredient";

/**
 * Saves the dish's new name, instructions and ingredient list, all or nothing. Listed
 * ingredient ids are kept, unlisted ones deleted, and ones without an id added
 * (docs/adr/0007).
 */
export const updateDish = (db: Database, id: string, changes: DishChanges): Promise<UpdateResult> =>
  db.transaction(async (tx) => {
    // Locks the row, so a concurrent delete or edit waits for this one.
    const current = await tx
      .select({ id: dish.id })
      .from(dish)
      .where(and(eq(dish.id, id), isNull(dish.deletedAt)))
      .for("update");
    if (current.length === 0) return "not-found";

    const keptIds = changes.ingredients.flatMap((item) => (item.id ? [item.id] : []));
    if (keptIds.length > 0) {
      const owned = await tx
        .select({ id: ingredient.id })
        .from(ingredient)
        .where(and(eq(ingredient.dishId, id), inArray(ingredient.id, keptIds)));
      if (owned.length !== keptIds.length) return "unknown-ingredient";
    }

    await tx
      .update(dish)
      // The database's clock, as for createdAt, so the two always compare correctly.
      .set({ name: changes.name, instructions: changes.instructions, updatedAt: sql`now()` })
      .where(eq(dish.id, id));
    await tx
      .delete(ingredient)
      .where(
        keptIds.length > 0
          ? and(eq(ingredient.dishId, id), notInArray(ingredient.id, keptIds))
          : eq(ingredient.dishId, id),
      );
    for (const [position, { id: ingredientId, name, quantity }] of changes.ingredients.entries()) {
      if (ingredientId) {
        await tx
          .update(ingredient)
          .set({ name, quantity, position })
          .where(eq(ingredient.id, ingredientId));
      } else {
        await tx.insert(ingredient).values({ dishId: id, name, quantity, position });
      }
    }
    return "updated";
  });
