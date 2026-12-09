// The New / edit dish form (wireframe 6): what it holds, and how a posted form becomes the
// input of dishes.create or dishes.update. Pure, so the server and the tests share it.

// The API's limits (modules/dishes router.ts). Repeated here because the frontend imports
// only types from the API (playbook ADR 0006); the API checks them again.
export const NAME_MAX = 120;
export const QUANTITY_MAX = 60;
export const INSTRUCTIONS_MAX = 10_000;
/** The largest Dish photo, as sent from the phone: 5 MB (modules/dishes photo.ts). */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/**
 * The photo limit as screens show it: "5 MB", in the locale's number format, so the number
 * stays out of the translated text (playbook i18n). Members read MB, not MiB.
 */
export const formatPhotoLimit = (locale: string): string =>
  new Intl.NumberFormat(locale, { style: "unit", unit: "megabyte" }).format(
    MAX_PHOTO_BYTES / (1024 * 1024),
  );

/**
 * One ingredient row as the form shows it. `key` tells rows apart while they are added,
 * removed and moved; `id` is the Ingredient's id when the dish already has it (ADR 0007).
 */
export type IngredientRow = { key: string; id: string | null; name: string; quantity: string };

/** What the form shows, as typed. */
export type DishFormValues = { name: string; instructions: string; ingredients: IngredientRow[] };

/** A new dish's form, before anything is typed. */
export const EMPTY_DISH_FORM: DishFormValues = { name: "", instructions: "", ingredients: [] };

export const FieldError = { Required: "required", TooLong: "tooLong" } as const;
export type FieldError = (typeof FieldError)[keyof typeof FieldError];

/**
 * Why a Dish photo wasn't saved: over MAX_PHOTO_BYTES, not a JPEG, PNG, WebP or HEIC
 * photo the API can read, or the API failed.
 */
export const PhotoError = {
  TooLarge: "tooLarge",
  Unsupported: "unsupported",
  Failed: "failed",
} as const;
export type PhotoError = (typeof PhotoError)[keyof typeof PhotoError];

/** The PhotoError a URL names (the Edit screen's `?photo=`), or null for anything else. */
export const photoErrorFrom = (value: string | null): PhotoError | null =>
  Object.values(PhotoError).find((error) => error === value) ?? null;

/** What is wrong with each field. Ingredient errors are keyed by the row's `key`. */
export type DishFormErrors = {
  name?: FieldError;
  instructions?: FieldError;
  photo?: PhotoError;
  ingredients: Record<string, { name?: FieldError; quantity?: FieldError }>;
};

/** The input dishes.create takes; dishes.update takes it with the dish's id. */
export type DishInput = {
  name: string;
  instructions: string;
  ingredients: { id?: string; name: string; quantity: string | null }[];
};

export type DishFormResult =
  | { ok: true; values: DishFormValues; input: DishInput }
  | { ok: false; values: DishFormValues; errors: DishFormErrors };

const text = (value: unknown): string => (typeof value === "string" ? value : "");

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** The posted rows. A row without a key can't have come from the form, so it is left out. */
const rowsFrom = (value: unknown): IngredientRow[] =>
  (Array.isArray(value) ? value : []).flatMap((row: unknown) => {
    if (!isRecord(row) || !text(row.key)) return [];
    return [
      {
        key: text(row.key),
        id: text(row.id) || null,
        name: text(row.name),
        quantity: text(row.quantity),
      },
    ];
  });

const fieldError = (value: string, max: number, required: boolean): FieldError | undefined => {
  if (required && !value) return FieldError.Required;
  if (value.length > max) return FieldError.TooLong;
  return undefined;
};

/**
 * Reads the form Qwik Router parsed (`ingredients.0.name` becomes an array of rows).
 * `values` is the form as typed, to show again if saving fails.
 * Text is trimmed, and rows with neither a name nor a quantity are left out, so an empty
 * last row never blocks saving. Anything not a string counts as empty.
 */
export const readDishForm = (posted: unknown): DishFormResult => {
  const raw = isRecord(posted) ? posted : {};
  const values: DishFormValues = {
    name: text(raw.name),
    instructions: text(raw.instructions),
    ingredients: rowsFrom(raw.ingredients),
  };

  const name = values.name.trim();
  const instructions = values.instructions.trim();
  const errors: DishFormErrors = { ingredients: {} };
  const nameError = fieldError(name, NAME_MAX, true);
  if (nameError) errors.name = nameError;
  const instructionsError = fieldError(instructions, INSTRUCTIONS_MAX, false);
  if (instructionsError) errors.instructions = instructionsError;

  const ingredients: DishInput["ingredients"] = [];
  for (const row of values.ingredients) {
    const rowName = row.name.trim();
    const quantity = row.quantity.trim();
    if (!rowName && !quantity) continue;
    const rowNameError = fieldError(rowName, NAME_MAX, true);
    const quantityError = fieldError(quantity, QUANTITY_MAX, false);
    if (rowNameError || quantityError) {
      errors.ingredients[row.key] = {
        ...(rowNameError ? { name: rowNameError } : {}),
        ...(quantityError ? { quantity: quantityError } : {}),
      };
    }
    ingredients.push({
      ...(row.id ? { id: row.id } : {}),
      name: rowName,
      quantity: quantity || null,
    });
  }

  const valid =
    !errors.name && !errors.instructions && Object.keys(errors.ingredients).length === 0;
  return valid
    ? { ok: true, values, input: { name, instructions, ingredients } }
    : { ok: false, values, errors };
};

/** What saving does to the dish's photo. */
export type PhotoChange =
  | { kind: "keep" }
  | { kind: "replace"; file: File }
  | { kind: "remove" }
  | { kind: "invalid"; error: PhotoError };

/**
 * Reads the photo input (`photo`) and the Remove photo checkbox (`removePhoto`). A browser
 * posts an empty file when none was picked, which keeps the photo. A picked photo wins
 * over Remove photo. Only the size is checked here: the API reads the bytes for the type.
 */
export const readPhotoChange = (posted: unknown): PhotoChange => {
  const raw = isRecord(posted) ? posted : {};
  const file = raw.photo instanceof File && raw.photo.size > 0 ? raw.photo : null;
  if (file) {
    return file.size > MAX_PHOTO_BYTES
      ? { kind: "invalid", error: PhotoError.TooLarge }
      : { kind: "replace", file };
  }
  return raw.removePhoto === "on" ? { kind: "remove" } : { kind: "keep" };
};
