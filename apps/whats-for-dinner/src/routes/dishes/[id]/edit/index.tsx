import { $, component$ } from "@qwik.dev/core";
import { Link, routeAction$, routeLoader$, useLocation } from "@qwik.dev/router";
import type { DocumentHead } from "@qwik.dev/router";
import { _ } from "compiled-i18n";
import { Alert, buttonClass, StatusMessage } from "@shared-apps/design-system";
import { DishForm } from "../../../../components/DishForm.tsx";
import { EMPTY_DISH_FORM, photoErrorFrom } from "../../../../dishes/dishForm.ts";
import { DISHES_PATH } from "../../../../dishes/paths.ts";
import { apiFor } from "../../../../server/api.ts";
import { deleteDish, loadDishForm, saveDish } from "../../../../server/dishForm.ts";

// Runs on the server only: the browser never calls the API (playbook ADR 0006).
export const useDishForm = routeLoader$(async (event) => {
  const page = await loadDishForm(apiFor(event), event.params.id, (error) => {
    console.error("Loading a dish to edit failed", error);
  });
  if (!page.ok) event.status(page.reason === "notFound" ? 404 : 502);
  return page;
});

export const useSaveDish = routeAction$(async (data, event) => {
  const outcome = await saveDish(apiFor(event), event.params.id, data, (error) => {
    console.error("Saving a dish failed", error);
  });
  // Qwik ends the request when the redirect is thrown.
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  if (outcome.ok) throw event.redirect(302, outcome.redirectTo);
  return outcome;
});

export const useDeleteDish = routeAction$(async (_data, event) => {
  const outcome = await deleteDish(apiFor(event), event.params.id, (error) => {
    console.error("Deleting a dish failed", error);
  });
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  if (outcome.ok) throw event.redirect(302, outcome.redirectTo);
  return outcome;
});

export default component$(() => {
  const page = useDishForm();
  const save = useSaveDish();
  const remove = useDeleteDish();
  const { params, url } = useLocation();
  // A successful save redirects, so a value here is always a failed save.
  const failed = save.value ?? null;

  if (!page.value.ok && !failed) {
    // No humour in errors (brief 10).
    return page.value.reason === "notFound" ? (
      <StatusMessage icon="dishes" title={_`Dish not found`} level={1}>
        {_`It may have been deleted.`}
        <Link q:slot="action" class={buttonClass("secondary")} href={DISHES_PATH}>
          {_`Back to dishes`}
        </Link>
      </StatusMessage>
    ) : (
      <Alert variant="warning" title={_`Couldn't load the dish`}>
        {_`Please try again in a moment.`}
      </Alert>
    );
  }

  // A save that failed because the dish was deleted meanwhile still shows what was typed,
  // on the same Edit dish screen, named as last typed.
  const dish = page.value.ok ? page.value.dish : null;
  return (
    <DishForm
      dish={{ id: params.id, name: dish?.name ?? failed?.values.name ?? "" }}
      values={failed?.values ?? dish?.values ?? EMPTY_DISH_FORM}
      errors={failed?.errors}
      failure={failed?.failure}
      deleteFailed={remove.value?.ok === false}
      photoUrl={dish?.photoUrl ?? null}
      // Set by a save that kept the dish but not its photo (server/dishForm.ts). Not after
      // the next failed save, which says what is wrong this time.
      photoNotSaved={failed ? null : photoErrorFrom(url.searchParams.get("photo"))}
      save={{
        path: save.actionPath,
        submit$: $((data: FormData) => save.submit(data)),
        running: save.isRunning,
      }}
      remove={{
        path: remove.actionPath,
        submit$: $((data: FormData) => remove.submit(data)),
        running: remove.isRunning,
      }}
      link={Link}
    />
  );
});

export const head: DocumentHead = () => ({ title: _`Edit dish · What's for dinner?` });
