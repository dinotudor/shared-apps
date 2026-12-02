import { $, component$ } from "@qwik.dev/core";
import { Link, routeAction$ } from "@qwik.dev/router";
import type { DocumentHead } from "@qwik.dev/router";
import { _ } from "compiled-i18n";
import { DishForm } from "../../../components/DishForm.tsx";
import type { DishFormValues } from "../../../dishes/dishForm.ts";
import { apiFor } from "../../../server/api.ts";
import { saveDish } from "../../../server/dishForm.ts";

const EMPTY: DishFormValues = { name: "", instructions: "", ingredients: [] };

// Runs on the server only: the browser never calls the API (playbook ADR 0006).
export const useSaveDish = routeAction$(async (data, event) => {
  const outcome = await saveDish(apiFor(event), null, data, (error) => {
    console.error("Creating a dish failed", error);
  });
  // Qwik ends the request when the redirect is thrown.
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  if (outcome.ok) throw event.redirect(302, outcome.redirectTo);
  return outcome;
});

export default component$(() => {
  const save = useSaveDish();
  // After a failed save, the form shows what was typed, with what to fix.
  // A successful save redirects, so a value here is always a failed save.
  const failed = save.value ?? null;
  return (
    <DishForm
      values={failed?.values ?? EMPTY}
      errors={failed?.errors}
      failure={failed?.failure}
      save={{
        path: save.actionPath,
        submit$: $((data: FormData) => save.submit(data)),
        running: save.isRunning,
      }}
      link={Link}
    />
  );
});

export const head: DocumentHead = () => ({ title: _`New dish · What's for dinner?` });
