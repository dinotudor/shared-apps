import { $, component$ } from "@qwik.dev/core";
import { Link, routeAction$, routeLoader$ } from "@qwik.dev/router";
import type { DocumentHead } from "@qwik.dev/router";
import { _ } from "compiled-i18n";
import { DishView } from "../../../components/DishView.tsx";
import type { DishPage } from "../../../dishes/model.ts";
import { apiFor } from "../../../server/api.ts";
import { loadDish } from "../../../server/dish.ts";
import { rateDish, saveFedUp } from "../../../server/dishActions.ts";
import { viewerFrom } from "../../../server/guard.ts";

// Loaders and actions run on the server only: the browser never calls the API (playbook
// ADR 0006).
export const useDishPage = routeLoader$(async (event): Promise<DishPage> => {
  // The layout's guard has already sent anyone signed out to sign-in.
  const viewer = viewerFrom(event);
  if (!viewer) return { ok: false, reason: "error" };
  const page = await loadDish(apiFor(event), event.params.id, viewer.id, (error) => {
    console.error("Loading a dish failed", error);
  });
  if (!page.ok && page.reason === "notFound") event.status(404);
  return page;
});

export const useRateDish = routeAction$((data, event) =>
  rateDish(apiFor(event), event.params.id, data, (error) => {
    console.error("Saving a score failed", error);
  }),
);

export const useSaveFedUp = routeAction$((data, event) =>
  saveFedUp(apiFor(event), event.params.id, data, (error) => {
    console.error("Saving a fed up mark failed", error);
  }),
);

export default component$(() => {
  const page = useDishPage();
  const rate = useRateDish();
  const fedUp = useSaveFedUp();
  const onRate$ = $(async (score: number) => (await rate.submit({ score })).value.ok);
  const onFedUp$ = $(async (value: boolean) => (await fedUp.submit({ fedUp: value })).value);
  return <DishView page={page.value} link={Link} onRate$={onRate$} onFedUp$={onFedUp$} />;
});

export const head: DocumentHead = ({ resolveValue }) => {
  const page = resolveValue(useDishPage);
  return {
    title: page.ok ? _`${page.dish.name} · What's for dinner?` : _`Dishes · What's for dinner?`,
  };
};
