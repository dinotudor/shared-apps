import { createDOM } from "@qwik.dev/core/testing";
import { describe, expect, it } from "vitest";
import { DishesView } from "../src/components/DishesView.tsx";
import type { DishesPage, DishListItem } from "../src/dishes/model.ts";
import styles from "../src/components/DishesView.module.css";

const dish = (id: string, name: string): DishListItem => ({
  id,
  name,
  ratings: null,
  photoUrl: null,
});

const found = (dishes: DishListItem[], query: Partial<DishesPage["query"]> = {}): DishesPage => ({
  query: { search: "", sort: "mostCooked", ...query },
  result: { ok: true, dishes },
});

const renderView = async (page: DishesPage, busy = false) => {
  const dom = await createDOM();
  await dom.render(<DishesView page={page} busy={busy} />);
  return dom.screen;
};

const text = (element: Element | null | undefined) =>
  element?.textContent.replace(/\s+/g, " ").trim();

// The sort links are a group named "Sort by".
const SORT_LINKS = `[role=group][aria-label="Sort by"] a`;

const chips = (screen: HTMLElement) =>
  Array.from(screen.querySelectorAll(SORT_LINKS)).map((link) => ({
    label: text(link),
    href: link.getAttribute("href"),
    current: link.getAttribute("aria-current"),
  }));

describe("DishesView", () => {
  it("has the Dishes heading and a New dish link", async () => {
    const screen = await renderView(found([dish("d1", "Moqueca")]));

    expect(text(screen.querySelector("h1"))).toBe("Dishes");
    const newDish = screen.querySelector('a[href="/dishes/new/"]');
    expect(text(newDish)).toBe("New dish");
  });

  it("lists a card for each dish, in the order the API gave", async () => {
    const screen = await renderView(
      found([dish("d1", "Strogonoff"), dish("d2", "Moqueca"), dish("d3", "Lasanha")]),
    );

    // Each card is one link to its dish, named by the dish first.
    const cards = Array.from(screen.querySelectorAll(`ul.${styles.list} > li > a`));
    expect(cards.map((card) => card.getAttribute("href"))).toEqual([
      "/dishes/d1/",
      "/dishes/d2/",
      "/dishes/d3/",
    ]);
    expect(cards.map((card) => text(card)?.split(" ")[0])).toEqual([
      "Strogonoff",
      "Moqueca",
      "Lasanha",
    ]);
  });

  it("announces how many dishes the list shows", async () => {
    const one = await renderView(found([dish("d1", "Moqueca")]));
    const two = await renderView(found([dish("d1", "Moqueca"), dish("d2", "Lasanha")]));

    expect(text(one.querySelector("p[role=status]"))).toBe("1 dish");
    expect(text(two.querySelector("p[role=status]"))).toBe("2 dishes");
  });

  it("searches with a GET form that keeps the current sort", async () => {
    const screen = await renderView(
      found([dish("d1", "Lasanha")], { search: "ricota", sort: "recent" }),
    );

    const form = screen.querySelector("form[role=search]");
    expect(form?.getAttribute("method")).toBe("get");
    expect(form?.getAttribute("action")).toBe("/dishes/");
    const input = form?.querySelector<HTMLInputElement>('input[name="q"]');
    expect(input?.getAttribute("type")).toBe("search");
    expect(input?.getAttribute("value")).toBe("ricota");
    expect(form?.querySelector("label[for]")?.textContent).toBe("Search by dish or ingredient");
    const sort = form?.querySelector('input[type="hidden"][name="sort"]');
    expect(sort?.getAttribute("value")).toBe("recent");
  });

  it("offers the three sorts as links, marking the current one", async () => {
    const screen = await renderView(found([dish("d1", "Moqueca")]));

    expect(chips(screen)).toEqual([
      { label: "Most cooked", href: "/dishes/?sort=mostCooked", current: "true" },
      { label: "Best score", href: "/dishes/?sort=bestScore", current: null },
      { label: "Recent", href: "/dishes/?sort=recent", current: null },
    ]);
  });

  it("keeps the search when changing the sort", async () => {
    const screen = await renderView(
      found([dish("d1", "Lasanha")], { search: "ricota fresca", sort: "bestScore" }),
    );

    expect(chips(screen).map(({ href, current }) => [href, current])).toEqual([
      ["/dishes/?q=ricota+fresca&sort=mostCooked", null],
      ["/dishes/?q=ricota+fresca&sort=bestScore", "true"],
      ["/dishes/?q=ricota+fresca&sort=recent", null],
    ]);
  });

  it("invites saving the first dish when there are none, without search or sort", async () => {
    const screen = await renderView(found([]));

    expect(text(screen.querySelector("h2"))).toBe("No dishes yet");
    expect(text(screen)).toContain("Nobody has saved a dish yet. Want to be the first?");
    expect(text(screen.querySelector('a[href="/dishes/new/"]'))).toBe("Save the first dish");
    // One main action per screen: the empty state's replaces the header's New dish.
    expect(screen.querySelectorAll('a[href="/dishes/new/"]')).toHaveLength(1);
    expect(screen.querySelector("form[role=search]")).toBeFalsy();
    expect(screen.querySelector('[role=group][aria-label="Sort by"]')).toBeFalsy();
  });

  it("says nothing matched a search, and keeps the search to change it", async () => {
    const screen = await renderView(found([], { search: "ricota" }));

    expect(text(screen.querySelector("h2"))).toBe("No dishes match “ricota”");
    expect(text(screen)).toContain("Try another name or ingredient, or save it as a new dish.");
    expect(screen.querySelector("form[role=search]")).toBeTruthy();
    expect(screen.querySelector(`ul.${styles.list}`)).toBeFalsy();
  });

  it("shows an error when the dishes couldn't be loaded, and keeps the search", async () => {
    const screen = await renderView({
      query: { search: "ricota", sort: "mostCooked" },
      result: { ok: false },
    });

    expect(text(screen)).toContain("Couldn't load the dishes");
    expect(screen.querySelector("form[role=search]")).toBeTruthy();
    expect(screen.querySelector(`ul.${styles.list}`)).toBeFalsy();
    // No "no dishes" message: we don't know that there are none.
    // A StatusMessage's title is the view's only h2.
    expect(screen.querySelector("h2")).toBeFalsy();
  });

  it("marks the results busy while a new search or sort loads", async () => {
    const idle = await renderView(found([dish("d1", "Moqueca")]));
    const loading = await renderView(found([dish("d1", "Moqueca")]), true);

    expect(idle.querySelector(`.${styles.results}`)?.getAttribute("aria-busy")).toBeFalsy();
    const results = loading.querySelector(`.${styles.results}`);
    expect(results?.getAttribute("aria-busy")).toBe("true");
    // The old list stays until the new one arrives, so nothing jumps.
    expect(results?.querySelector(`ul.${styles.list}`)).toBeTruthy();
  });
});
