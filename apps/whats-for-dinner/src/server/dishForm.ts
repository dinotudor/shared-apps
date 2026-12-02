import { readDishForm } from "../dishes/dishForm.ts";
import type { DishFormErrors, DishFormValues } from "../dishes/dishForm.ts";
import { DISHES_PATH, dishPath, dishesHref } from "../dishes/paths.ts";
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
    // STUB(#23): photos come with object storage.
    return { ok: true, dish: { id: dish.id, name: dish.name, values, photoUrl: null } };
  } catch (error) {
    if (isDishNotFound(error) || errorData(error).code === "BAD_REQUEST") {
      return { ok: false, reason: "notFound" };
    }
    report(error);
    return { ok: false, reason: "unexpected" };
  }
};

/**
 * Saves the posted form: creates a dish when `id` is null, otherwise updates that dish,
 * keeping the ids of the ingredients it already has (docs/adr/0007). Invalid input never
 * reaches the API. Afterwards a new dish goes to Dishes, listed newest first so it shows
 * at the top, and an edited dish goes to its own page.
 */
export const saveDish = async (
  api: DishesApi,
  id: string | null,
  posted: unknown,
  report: (error: unknown) => void,
): Promise<SaveOutcome> => {
  const form = readDishForm(posted);
  if (!form.ok) return { ok: false, values: form.values, errors: form.errors, failure: null };
  try {
    if (id === null) {
      await api.dishes.create.mutate(form.input);
      return { ok: true, redirectTo: dishesHref({ search: "", sort: "recent" }) };
    }
    await api.dishes.update.mutate({ id, ...form.input });
    return { ok: true, redirectTo: dishPath(id) };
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
