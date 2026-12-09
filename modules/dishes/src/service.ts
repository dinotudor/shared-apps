import { randomUUID } from "node:crypto";
import type { Database } from "@shared-apps/db";
import type { ObjectStorage } from "@shared-apps/storage";
import { addDays, todayIn } from "./calendarDay.ts";
import type { CalendarDay } from "./calendarDay.ts";
import { DishNotFoundError, UnknownIngredientError, UnsupportedPhotoError } from "./errors.ts";
import type { Dish, DishChanges, DishQuery, DishSummary, NewDish } from "./model.ts";
import { preparePhoto } from "./photo.ts";
import {
  findDish,
  insertDish,
  isLiveDish,
  listDishes,
  markDishDeleted,
  replacePhotoKey,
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
  /**
   * Makes `bytes`, an uploaded JPEG, PNG, WebP or HEIC, the dish's photo, and deletes the
   * one it replaces. Throws PhotoTooLargeError or UnsupportedPhotoError (keeping the current
   * photo), and DishNotFoundError for a deleted or unknown dish.
   */
  setPhoto: (dishId: string, bytes: Uint8Array) => Promise<void>;
  /**
   * Takes the dish's photo away and deletes it from storage. Nothing to do when it has none.
   * Throws DishNotFoundError for a deleted or unknown dish.
   */
  removePhoto: (dishId: string) => Promise<void>;
};

/** How long a Fed up mark lasts: it is active through today plus this many days. */
export const FED_UP_DAYS = 21;

/** What the module needs from the API's configuration. */
export type DishesConfig = {
  /** What's for dinner's time zone, an IANA name: what Today is (brief D1). */
  timeZone: string;
  /** The clock. Tests set it; the API uses the real one. */
  now?: () => Date;
  /** Where Dish photos are kept. */
  photos: ObjectStorage;
  /**
   * For failures the caller doesn't see in full: a replaced photo that couldn't be deleted,
   * and the image library's error behind a photo refused as unsupported.
   */
  log: { error: (fields: Record<string, unknown>, message: string) => void };
};

// Where a Dish photo's two sizes are, under its photo key.
const fullKey = (photoKey: string) => `${photoKey}/full.webp`;
const thumbnailKey = (photoKey: string) => `${photoKey}/thumbnail.webp`;
const WEBP = "image/webp";

export const createDishes = (
  db: Database,
  { timeZone, now = () => new Date(), photos, log }: DishesConfig,
): Dishes => {
  const today = () => todayIn(timeZone, now());

  const urlOf = (photoKey: string | null, keyFor: (photoKey: string) => string) =>
    photoKey ? photos.signedUrl(keyFor(photoKey)) : Promise.resolve(null);

  const deletePhoto = (photoKey: string) =>
    Promise.all([photos.delete(fullKey(photoKey)), photos.delete(thumbnailKey(photoKey))]);

  /**
   * Deletes a photo nothing points at any more. A failure leaves objects behind but the dish
   * is right, so it is logged for a clean-up, not shown to the member as a failed save.
   */
  const deleteLeftover = async (dishId: string, photoKey: string) => {
    try {
      await deletePhoto(photoKey);
    } catch (error) {
      log.error({ err: error, dishId, photoKey }, "could not delete a replaced dish photo");
    }
  };

  return {
    list: async (viewerId, query) => {
      const found = await listDishes(db, { viewerId, today: today() }, query);
      return Promise.all(
        found.map(async ({ photoKey, ...summary }) => ({
          ...summary,
          thumbnailUrl: await urlOf(photoKey, thumbnailKey),
        })),
      );
    },
    create: async (createdById, input) => ({ id: await insertDish(db, createdById, input) }),
    get: async (viewerId, id, { includeDeleted = false } = {}) => {
      const found = await findDish(db, { viewerId, today: today() }, id);
      if (!found || (found.deletedAt && !includeDeleted)) throw new DishNotFoundError();
      const { photoKey, ...stored } = found;
      return { ...stored, photoUrl: await urlOf(photoKey, fullKey) };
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
    setPhoto: async (dishId, bytes) => {
      // Before the work of resizing, which is wasted on a dish that isn't there.
      if (!(await isLiveDish(db, dishId))) throw new DishNotFoundError();
      const { full, thumbnail } = await preparePhoto(bytes).catch((error: unknown) => {
        // The member is told the photo can't be read. Whether the file was broken or the
        // image library failed only shows in the cause, so that goes to the log.
        if (error instanceof UnsupportedPhotoError && error.cause) {
          log.error({ err: error.cause, dishId }, "could not read a dish photo");
        }
        throw error;
      });

      const photoKey = `dishes/${dishId}/${randomUUID()}`;
      try {
        await Promise.all([
          photos.put(fullKey(photoKey), full, WEBP),
          photos.put(thumbnailKey(photoKey), thumbnail, WEBP),
        ]);
      } catch (error) {
        // One size may be stored already. Nothing points at it, so it goes.
        await deleteLeftover(dishId, photoKey);
        throw error;
      }

      const replaced = await replacePhotoKey(db, dishId, photoKey).catch(async (error: unknown) => {
        await deleteLeftover(dishId, photoKey);
        throw error;
      });
      if (!replaced) {
        // Deleted while the photo was being stored.
        await deleteLeftover(dishId, photoKey);
        throw new DishNotFoundError();
      }
      // Only once the dish points at the new photo: until then the old one is still shown.
      if (replaced.previousKey) await deleteLeftover(dishId, replaced.previousKey);
    },
    removePhoto: async (dishId) => {
      const removed = await replacePhotoKey(db, dishId, null);
      if (!removed) throw new DishNotFoundError();
      if (removed.previousKey) await deleteLeftover(dishId, removed.previousKey);
    },
  };
};
