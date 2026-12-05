import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "@shared-apps/auth/schema";

// Exported so drizzle-kit writes CREATE SCHEMA (docs/adr/0002).
export const dishes = pgSchema("dishes");

/** GLOSSARY: Dish. A set `deleted_at` makes it a Deleted dish. */
export const dish = dishes.table("dish", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  instructions: text("instructions").notNull().default(""),
  // GLOSSARY: Dish photo. Where its objects are in storage, `<key>/full.webp` and
  // `<key>/thumbnail.webp`; null when the dish has none. A new key for every photo, so a
  // browser never shows a replaced photo from its cache.
  photoKey: text("photo_key"),
  // Null once the creator's account is deleted: the dish stays for the other members.
  createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

/**
 * GLOSSARY: Ingredient. Keeps its id across edits of the dish (docs/adr/0007), because
 * missing ingredients on past meals will point at it.
 */
export const ingredient = dishes.table(
  "ingredient",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dishId: uuid("dish_id")
      .notNull()
      .references(() => dish.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // Free text ("2 cups", "a pinch"); null when not given.
    quantity: text("quantity"),
    // 0-based order in the dish. Not unique: an edit renumbers rows one at a time.
    position: integer("position").notNull(),
  },
  (table) => [index("ingredient_dish_id_idx").on(table.dishId)],
);

/**
 * A member's Score and Fed up mark for a dish: current values only, no history (brief D4).
 * Either can be unset, because they are separate: a member can be fed up with a dish they
 * never scored.
 */
export const rating = dishes.table(
  "rating",
  {
    dishId: uuid("dish_id")
      .notNull()
      .references(() => dish.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // GLOSSARY: Score. A whole number from 0 to 10; null when the member hasn't scored it.
    score: smallint("score"),
    // GLOSSARY: Fed up. The last day it is active, in What's for dinner's time zone; null when not.
    // A date, not a timestamp: the rule counts calendar days there.
    fedUpUntil: date("fed_up_until"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.dishId, table.userId] }),
    check("rating_score_range", sql`${table.score} between 0 and 10`),
  ],
);
