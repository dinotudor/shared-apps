import { PhotoError, readDishForm, readPhotoChange } from "../dishes/dishForm.ts";
import type { DishFormErrors, DishFormValues, PhotoChange } from "../dishes/dishForm.ts";
import { DISHES_PATH, dishEditPath, dishPath, dishesHref } from "../dishes/paths.ts";
import type { ApiClient } from "./api.ts";

type DishesApi = Pick<ApiClient, "dishes">;

/** Why a dish couldn't be loaded or saved: deleted (or never existed), or anything else. */
export type DishFailure = "notFound" | "unexpected";

/** The Edit dish page's data: the dish as the form shows it, or why there is none. */
export type DishFormPage =
  | {
      ok: true;
      dish: { id: string; name: string; values: DishFormValues; photoUrl: string | null };
    }
  | { ok: false; reason: DishFailure };

/**
 * What saving returns to the page when it doesn't redirect: the form as typed, with its
 * errors, or the API's failure (`failure` is null for invalid input).
 */
export type SaveFailure = {
  ok: false;
  values: DishFormValues;
  errors: DishFormErrors;
  failure: DishFailure | null;
};

export type SaveOutcome = { ok: true; redirectTo: string } | SaveFailure;

export type DeleteOutcome = { ok: true; redirectTo: string } | { ok: false };

/** The tRPC error's data, as packages/api-core shapes it, when `error` carries one. */
const errorData = (error: unknown): { code?: unknown; domainCode?: unknown } => {
  if (typeof error !== "object" || error === null || !("data" in error)) return {};
  const { data } = error;
  return typeof data === "object" && data !== null ? data : {};
};

const isDishNotFound = (error: unknown): boolean =>
  errorData(error).domainCode === "dish_not_found";

/**
 * The Edit dish page's data. A Deleted dish, or an id that isn't a dish id at all
 * (the API refuses it as BAD_REQUEST), is "not found"; other failures go to `report`.
 */
export const loadDishForm = async (
  api: DishesApi,
  id: string,
  report: (error: unknown) => void,
): Promise<DishFormPage> => {
  try {
    const dish = await api.dishes.get.query({ id });
    const values: DishFormValues = {
      name: dish.name,
      instructions: dish.instructions,
      // The ingredient's id is the row's key too: it is already unique within the dish.
      ingredients: dish.ingredients.map(({ id: ingredientId, name, quantity }) => ({
        key: ingredientId,
        id: ingredientId,
        name,
        quantity: quantity ?? "",
      })),
    };
    return { ok: true, dish: { id: dish.id, name: dish.name, values, photoUrl: dish.photoUrl } };
  } catch (error) {
    if (isDishNotFound(error) || errorData(error).code === "BAD_REQUEST") {
      return { ok: false, reason: "notFound" };
    }
    report(error);
    return { ok: false, reason: "unexpected" };
  }
};

/** The photo's API errors a member can act on, by domain code. */
const PHOTO_ERRORS: Record<string, PhotoError> = {
  photo_too_large: PhotoError.TooLarge,
  unsupported_photo: PhotoError.Unsupported,
};

/**
 * Applies the photo change to a saved dish. Returns why it failed, or null once done; an
 * unexpected failure goes to `report`.
 */
const savePhoto = async (
  api: DishesApi,
  dishId: string,
  change: PhotoChange,
  report: (error: unknown) => void,
): Promise<PhotoError | null> => {
  try {
    if (change.kind === "replace") {
      // Multipart, as the browser sent it: tRPC's httpLink posts FormData as it is.
      const form = new FormData();
      form.set("dishId", dishId);
      form.set("photo", change.file);
      await api.dishes.setPhoto.mutate(form);
    } else if (change.kind === "remove") {
      await api.dishes.removePhoto.mutate({ dishId });
    }
    return null;
  } catch (error) {
    const { domainCode, code } = errorData(error);
    const known = typeof domainCode === "string" ? PHOTO_ERRORS[domainCode] : undefined;
    if (known) return known;
    // Past the API's body limit, before the dishes module could say so.
    if (code === "PAYLOAD_TOO_LARGE") return PhotoError.TooLarge;
    report(error);
    return PhotoError.Failed;
  }
};

/**
 * Saves the posted form: creates a dish when `id` is null, otherwise updates that dish,
 * keeping the ids of the ingredients it already has (docs/adr/0007), then its photo.
 * Invalid input, a photo over 5 MB included, never reaches the API. Afterwards a new dish
 * goes to Dishes, listed newest first so it shows at the top, and an edited dish goes to
 * its own page. When the dish saved but its photo didn't, it goes to the dish's Edit
 * screen instead, which says why (`?photo=`): New dish again would create it twice.
 */
export const saveDish = async (
  api: DishesApi,
  id: string | null,
  posted: unknown,
  report: (error: unknown) => void,
): Promise<SaveOutcome> => {
  const form = readDishForm(posted);
  const photo = readPhotoChange(posted);
  if (!form.ok || photo.kind === "invalid") {
    const errors = form.ok ? { ingredients: {} } : form.errors;
    return {
      ok: false,
      values: form.values,
      errors: photo.kind === "invalid" ? { ...errors, photo: photo.error } : errors,
      failure: null,
    };
  }
  try {
    let dishId: string;
    let redirectTo: string;
    if (id === null) {
      dishId = (await api.dishes.create.mutate(form.input)).id;
      redirectTo = dishesHref({ search: "", sort: "recent" });
    } else {
      await api.dishes.update.mutate({ id, ...form.input });
      dishId = id;
      redirectTo = dishPath(id);
    }
    const photoError = await savePhoto(api, dishId, photo, report);
    return {
      ok: true,
      redirectTo: photoError ? `${dishEditPath(dishId)}?photo=${photoError}` : redirectTo,
    };
  } catch (error) {
    const notFound = isDishNotFound(error);
    if (!notFound) report(error);
    return {
      ok: false,
      values: form.values,
      errors: { ingredients: {} },
      failure: notFound ? "notFound" : "unexpected",
    };
  }
};

/**
 * Deletes the dish (a soft delete: past days still show it). A dish someone already
 * deleted counts as done, since that is what the member asked for.
 */
export const deleteDish = async (
  api: DishesApi,
  id: string,
  report: (error: unknown) => void,
): Promise<DeleteOutcome> => {
  try {
    await api.dishes.delete.mutate({ id });
  } catch (error) {
    if (!isDishNotFound(error)) {
      report(error);
      return { ok: false };
    }
  }
  return { ok: true, redirectTo: DISHES_PATH };
};
