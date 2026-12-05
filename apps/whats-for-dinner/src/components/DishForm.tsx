import { component$, useSignal, useStore, useVisibleTask$ } from "@qwik.dev/core";
import type { QRL } from "@qwik.dev/core";
import { _ } from "compiled-i18n";
import { Alert, Button, Dialog, Icon, TextArea, TextField } from "@shared-apps/design-system";
import { INSTRUCTIONS_MAX, NAME_MAX, QUANTITY_MAX } from "../dishes/dishForm.ts";
import type {
  DishFormErrors,
  DishFormValues,
  FieldError,
  IngredientRow,
  PhotoError,
} from "../dishes/dishForm.ts";
import { DISHES_PATH, dishPath } from "../dishes/paths.ts";
import type { DishFailure } from "../server/dishForm.ts";
import { AnyLink } from "./AnyLink.tsx";
import type { LinkComponent } from "./AnyLink.tsx";
import { photoErrorMessage, PhotoPicker } from "./PhotoPicker.tsx";
import styles from "./DishForm.module.css";

/**
 * A route action, as the form needs it. Without `submit$`, or before the page's script
 * loads, the form posts to `path` as plain HTML and the server renders the result.
 */
export type FormAction = {
  path: string;
  submit$?: QRL<(data: FormData) => unknown>;
  /** The action is running: its submit button is disabled, so it isn't sent twice. */
  running?: boolean;
};

export type DishFormProps = {
  /** The dish being edited, as saved. Without it the form creates a new dish. */
  dish?: { id: string; name: string };
  /** What the fields show: the dish, an empty form, or what was typed before a failed save. */
  values: DishFormValues;
  errors?: DishFormErrors | undefined;
  /** Why the last save failed at the API; null or absent when it didn't. */
  failure?: DishFailure | null | undefined;
  /** The last delete failed. */
  deleteFailed?: boolean;
  photoUrl?: string | null;
  /** The dish was saved but its photo wasn't, and why: after a save that redirected here. */
  photoNotSaved?: PhotoError | null | undefined;
  save: FormAction;
  /** Deletes the dish. Only an edit has it. */
  remove?: FormAction;
  link?: LinkComponent;
};

// Functions, not constants: labels are translated per render (docs/adr/0009).
const nameMessage = (error: FieldError | undefined, required: string): string | undefined => {
  if (error === "required") return required;
  if (error === "tooLong") return _`Use at most ${NAME_MAX} characters.`;
  return undefined;
};

const lengthMessage = (error: FieldError | undefined, max: number): string | undefined =>
  error === "tooLong" ? _`Use at most ${max} characters.` : undefined;

const NEW_KEY_PREFIX = "new-";

/** The next free key for a new row, past any posted back after a failed save. */
const nextNewKey = (rows: IngredientRow[]): number =>
  Math.max(
    0,
    ...rows.map(({ key }) =>
      key.startsWith(NEW_KEY_PREFIX) ? Number(key.slice(NEW_KEY_PREFIX.length)) || 0 : 0,
    ),
  ) + 1;

const emptyRow = (n: number): IngredientRow => ({
  key: `${NEW_KEY_PREFIX}${String(n)}`,
  id: null,
  name: "",
  quantity: "",
});

/**
 * Moves a row to another position. Module-level: an event handler can't capture a
 * function declared in the component, since Qwik has to serialize what handlers capture.
 */
const moveRow = (rows: IngredientRow[], from: number, to: number) => {
  rows.splice(to, 0, ...rows.splice(from, 1));
};

/**
 * The New / edit dish screen (wireframe 6): photo, name, the ingredient rows (add, remove,
 * move up and down), instructions, Save, and for an edit, Delete with a confirmation.
 * Each field posts under the name readDishForm reads.
 */
export const DishForm = component$<DishFormProps>((props) => {
  const { dish, values, errors, save, remove, link } = props;
  const initialRows = values.ingredients.length > 0 ? values.ingredients : [emptyRow(1)];
  const state = useStore({
    rows: initialRows.map((row) => ({ ...row })),
    nextKey: nextNewKey(initialRows),
    // The row whose name field should get focus after the next render.
    focusKey: null as string | null,
  });
  const confirmDelete = useSignal(false);
  const fieldset = useSignal<HTMLFieldSetElement>();

  // Focus follows the change, so keyboard and screen reader users stay in place: an added
  // row's name field, or Add ingredient once a row is removed. The DOM must exist first.
  // eslint-disable-next-line qwik/no-use-visible-task -- focus needs the rendered DOM
  useVisibleTask$(({ track }) => {
    const key = track(() => state.focusKey);
    if (key === null) return;
    const index = state.rows.findIndex((row) => row.key === key);
    const selector =
      index === -1 ? "[data-add-ingredient]" : `input[name="ingredients.${String(index)}.name"]`;
    fieldset.value?.querySelector<HTMLElement>(selector)?.focus();
    state.focusKey = null;
  });

  const hasFieldErrors =
    Boolean(errors?.name ?? errors?.instructions ?? errors?.photo) ||
    Object.keys(errors?.ingredients ?? {}).length > 0;
  const lastIndex = state.rows.length - 1;

  return (
    <div class="stack">
      <div>
        <AnyLink link={link} href={dish ? dishPath(dish.id) : DISHES_PATH} class={styles.back}>
          <Icon name="back" size={20} />
          {_`Back`}
        </AnyLink>
        <h1>{dish ? _`Edit dish` : _`New dish`}</h1>
      </div>

      {/* Always on the page, so a new message is announced when it appears. */}
      <div role="alert">
        {/* No humour in errors (brief 10). */}
        {props.failure === "notFound" ? (
          <Alert variant="warning" title={_`This dish no longer exists`}>
            {_`Someone may have deleted it. What you typed is still here.`}
          </Alert>
        ) : props.failure === "unexpected" ? (
          <Alert variant="warning" title={_`Couldn't save the dish`}>
            {_`Please try again in a moment.`}
          </Alert>
        ) : props.photoNotSaved ? (
          <Alert variant="warning" title={_`The dish was saved, but not its photo`}>
            {photoErrorMessage(props.photoNotSaved)}
          </Alert>
        ) : props.deleteFailed ? (
          <Alert variant="warning" title={_`Couldn't delete the dish`}>
            {_`Please try again in a moment.`}
          </Alert>
        ) : hasFieldErrors ? (
          <Alert variant="warning">{_`Check the fields marked below.`}</Alert>
        ) : null}
      </div>

      <form
        class="stack"
        method="post"
        // Sends the photo's bytes: a form posted without JavaScript sends only its name.
        enctype="multipart/form-data"
        action={save.path}
        // Our messages, not the browser's: the server checks every field (dishForm.ts).
        noValidate
        preventdefault:submit={Boolean(save.submit$)}
        onSubmit$={(_event, form) => save.submit$?.(new FormData(form))}
      >
        <PhotoPicker
          photoUrl={props.photoUrl ?? null}
          error={errors?.photo ?? props.photoNotSaved ?? undefined}
        />

        <TextField
          name="name"
          label={_`Name`}
          placeholder={_`E.g. Eggplant lasagna`}
          value={values.name}
          maxLength={NAME_MAX}
          autoComplete="off"
          error={nameMessage(errors?.name, _`Give the dish a name to save it.`)}
        />

        <fieldset ref={fieldset} class={styles.ingredients}>
          <legend class={styles.legend}>{_`Ingredients`}</legend>
          <ol class={styles.rows}>
            {state.rows.map((row, index) => {
              const n = index + 1;
              const rowErrors = errors?.ingredients[row.key];
              return (
                <li key={row.key} class={styles.row}>
                  <input type="hidden" name={`ingredients.${String(index)}.key`} value={row.key} />
                  {row.id && (
                    <input type="hidden" name={`ingredients.${String(index)}.id`} value={row.id} />
                  )}
                  <TextField
                    class={styles.name}
                    name={`ingredients.${String(index)}.name`}
                    label={_`Ingredient ${n}`}
                    placeholder={_`Name`}
                    value={row.name}
                    maxLength={NAME_MAX}
                    autoComplete="off"
                    error={nameMessage(
                      rowErrors?.name,
                      _`Give this ingredient a name, or clear its quantity.`,
                    )}
                    onInput$={(_event, input) => {
                      row.name = input.value;
                    }}
                  />
                  <TextField
                    class={styles.quantity}
                    name={`ingredients.${String(index)}.quantity`}
                    label={_`Quantity ${n}`}
                    placeholder={_`Qty.`}
                    value={row.quantity}
                    maxLength={QUANTITY_MAX}
                    autoComplete="off"
                    error={lengthMessage(rowErrors?.quantity, QUANTITY_MAX)}
                    onInput$={(_event, input) => {
                      row.quantity = input.value;
                    }}
                  />
                  <div class={styles.rowActions}>
                    <button
                      type="button"
                      class={[styles.iconButton, styles.up]}
                      aria-label={_`Move ingredient ${n} up`}
                      disabled={index === 0}
                      onClick$={() => {
                        moveRow(state.rows, index, index - 1);
                      }}
                    >
                      <Icon name="back" size={20} />
                    </button>
                    <button
                      type="button"
                      class={[styles.iconButton, styles.down]}
                      aria-label={_`Move ingredient ${n} down`}
                      disabled={index === lastIndex}
                      onClick$={() => {
                        moveRow(state.rows, index, index + 1);
                      }}
                    >
                      <Icon name="forward" size={20} />
                    </button>
                    <button
                      type="button"
                      class={styles.iconButton}
                      aria-label={_`Remove ingredient ${n}`}
                      onClick$={() => {
                        state.rows.splice(index, 1);
                        // One row always stays, so there is somewhere to type.
                        if (state.rows.length === 0) state.rows.push(emptyRow(state.nextKey++));
                        // A key no row has: focus goes to Add ingredient.
                        state.focusKey = "";
                      }}
                    >
                      <Icon name="close" size={20} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
          <Button
            data-add-ingredient
            variant="text"
            icon="plus"
            onClick$={() => {
              const row = emptyRow(state.nextKey++);
              state.rows.push(row);
              state.focusKey = row.key;
            }}
          >
            {_`Add ingredient`}
          </Button>
        </fieldset>

        <TextArea
          name="instructions"
          label={_`Instructions`}
          placeholder={_`Write the steps`}
          value={values.instructions}
          rows={6}
          maxLength={INSTRUCTIONS_MAX}
          error={lengthMessage(errors?.instructions, INSTRUCTIONS_MAX)}
        />

        <Button type="submit" disabled={save.running}>
          {_`Save dish`}
        </Button>
      </form>

      {dish && remove && (
        <>
          <Button
            variant="danger"
            icon="trash"
            onClick$={() => {
              confirmDelete.value = true;
            }}
          >
            {_`Delete dish`}
          </Button>
          {/* A soft delete (brief 3.1): the dish is hidden, not erased, and the app can't restore it. */}
          <Dialog open={confirmDelete} title={_`Delete ${dish.name}?`}>
            <p>
              {_`It leaves the dish list and planning. Past days still show it, and its scores are kept. This can't be undone.`}
            </p>
            <form
              q:slot="actions"
              class={styles.dialogActions}
              method="post"
              action={remove.path}
              preventdefault:submit={Boolean(remove.submit$)}
              onSubmit$={(_event, form) => remove.submit$?.(new FormData(form))}
            >
              <Button
                variant="secondary"
                onClick$={() => {
                  confirmDelete.value = false;
                }}
              >
                {_`Cancel`}
              </Button>
              <Button type="submit" variant="danger" disabled={remove.running}>
                {_`Delete`}
              </Button>
            </form>
          </Dialog>
        </>
      )}
    </div>
  );
});
