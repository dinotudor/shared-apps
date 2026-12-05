import { $ } from "@qwik.dev/core";
import { createDOM } from "@qwik.dev/core/testing";
import { beforeEach, describe, expect, it } from "vitest";
import { DishView } from "../src/components/DishView.tsx";
import type { DishDetail, DishPage, FedUpResult } from "../src/dishes/model.ts";
import styles from "../src/components/DishView.module.css";

const lasanha = (changes: Partial<DishDetail> = {}): DishPage => ({
  ok: true,
  dish: {
    id: "d1",
    name: "Lasanha de berinjela",
    createdBy: "Ana",
    photoUrl: null,
    ingredients: [
      { id: "i1", name: "Berinjela", quantity: "2" },
      { id: "i2", name: "Sal", quantity: null },
    ],
    instructions: "Grelhe a berinjela.\nMonte as camadas.",
    averageScore: 8.5,
    viewerScore: null,
    viewerFedUpUntil: null,
    otherMembers: [],
    ...changes,
  },
});

// Saves the test controls: each call waits until the test settles it, so it can look at
// the page while a save is still on its way.
type Pending<T> = { input: unknown; settle: (result: T) => void };
// On globalThis: the optimizer moves each `$` function into its own module, which loads
// its own copy of this file, so a module-level array here wouldn't be the one they fill.
type Saves = { rate: Pending<boolean>[]; fedUp: Pending<FedUpResult>[] };
const saves = (): Saves => {
  const holder = globalThis as { dishViewSaves?: Saves };
  holder.dishViewSaves ??= { rate: [], fedUp: [] };
  return holder.dishViewSaves;
};
const rateCalls = saves().rate;
const fedUpCalls = saves().fedUp;

const onRate = $(
  (score: number) =>
    new Promise<boolean>((settle) => {
      saves().rate.push({ input: score, settle });
    }),
);
const onFedUp = $(
  (fedUp: boolean) =>
    new Promise<FedUpResult>((settle) => {
      saves().fedUp.push({ input: fedUp, settle });
    }),
);

beforeEach(() => {
  rateCalls.length = 0;
  fedUpCalls.length = 0;
});

const renderView = async (page: DishPage) => {
  const dom = await createDOM();
  await dom.render(<DishView page={page} onRate$={onRate} onFedUp$={onFedUp} />);
  return dom;
};

const text = (element: Element | null | undefined) =>
  element?.textContent.replace(/\s+/g, " ").trim();

const get = (root: ParentNode, selector: string): HTMLElement => {
  const found = root.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};

const SCORE_GROUP = `[role=group][aria-label="My score, 0 to 10"]`;
const scoreButton = (screen: HTMLElement, score: number) =>
  Array.from(screen.querySelectorAll(`${SCORE_GROUP} button`)).find(
    (button) => text(button) === String(score),
  ) as HTMLElement;
const pressedScores = (screen: HTMLElement) =>
  Array.from(screen.querySelectorAll(`${SCORE_GROUP} button[aria-pressed=true]`)).map(text);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Retries `check` until it passes: the page updates a moment after a click or a save, not
 * in the same tick. Fails with check's own error after `ms`.
 */
const eventually = async (check: () => void, ms = 1000) => {
  const start = Date.now();
  for (;;) {
    try {
      check();
      return;
    } catch (error) {
      if (Date.now() - start > ms) throw error;
      await sleep(5);
    }
  }
};

type UserEvent = Awaited<ReturnType<typeof renderView>>["userEvent"];

/**
 * Clicks without waiting for the click handler, which waits for the save the test settles
 * later. Returns the handler's end, to await once the save is settled.
 */
const click = (userEvent: UserEvent, element: HTMLElement) => ({
  done: userEvent(element, "click"),
});

/** Waits until the page has asked for `count` saves. */
const saveAsked = (calls: readonly unknown[], count: number) =>
  eventually(() => {
    expect(calls).toHaveLength(count);
  });

/** Each line under "Family scores", as "Name: tag, tag". */
const memberRows = (screen: HTMLElement) =>
  Array.from(screen.querySelectorAll(`section[aria-labelledby="member-scores"] li`)).map((row) => {
    const name = text(row.querySelector(`.${styles.memberName}`));
    const tags = Array.from(row.querySelectorAll(`.${styles.tags} > span`)).map(text);
    return `${name ?? ""}: ${tags.join(", ")}`;
  });

/** The Fed up toggle: the one button that says "Fed up". */
const fedUpButton = (screen: HTMLElement): HTMLElement => {
  const found = Array.from(screen.querySelectorAll("button")).find((button) =>
    text(button)?.includes("Fed up"),
  );
  if (!found) throw new Error("no Fed up button");
  return found;
};

/** The score band that is lit: the one marked current. */
const litBand = (screen: HTMLElement) => text(get(screen, "li[aria-current=true]"));

describe("DishView", () => {
  it("shows the dish's name, who created it and the family's average score", async () => {
    const { screen } = await renderView(lasanha());

    expect(text(screen.querySelector("h1"))).toBe("Lasanha de berinjela");
    expect(screen.textContent).toContain("Created by Ana");
    expect(screen.textContent).toContain("everyone 8.5");
    // 8.5 is in the 😍 band, as on the Dishes page.
    expect(text(get(screen, "h1 + p"))).toMatch(/😍$/);
  });

  it("shows the dish's photo above its name and scores, described by the dish's name", async () => {
    const { screen } = await renderView(lasanha({ photoUrl: "/photos/d1.webp" }));

    const img = screen.querySelector(`.${styles.photo} img`);
    expect(img?.getAttribute("src")).toBe("/photos/d1.webp");
    expect(img?.getAttribute("alt")).toBe("Lasanha de berinjela");
    expect(screen.querySelector(`.${styles.photo}`)?.getAttribute("aria-hidden")).toBeFalsy();
  });

  it("shows a quiet placeholder, hidden from screen readers, for a dish without a photo", async () => {
    const { screen } = await renderView(lasanha());

    const placeholder = screen.querySelector(`.${styles.photo}`);
    expect(placeholder?.getAttribute("aria-hidden")).toBe("true");
    expect(placeholder?.querySelector("img")).toBeFalsy();
  });

  it("leaves out the creator when they are no longer a member", async () => {
    const { screen } = await renderView(lasanha({ createdBy: null }));

    expect(screen.textContent).not.toContain("Created by");
  });

  it("lists the ingredients with their quantities, and the instructions", async () => {
    const { screen } = await renderView(lasanha());

    const items = Array.from(
      screen.querySelectorAll(`section[aria-labelledby="ingredients"] li`),
    ).map(text);
    expect(items).toEqual(["Berinjela 2", "Sal"]);
    expect(screen.textContent).toContain("Grelhe a berinjela.");
  });

  it("says so when the dish has no ingredients or instructions yet", async () => {
    const { screen } = await renderView(lasanha({ ingredients: [], instructions: "" }));

    expect(screen.textContent).toContain("No ingredients yet.");
    expect(screen.textContent).toContain("No instructions yet.");
  });

  it("links to the dish's edit page and back to the dishes", async () => {
    const { screen } = await renderView(lasanha());

    expect(get(screen, 'a[href="/dishes/d1/edit/"]').getAttribute("aria-label")).toBe("Edit dish");
    expect(screen.querySelector('a[href="/dishes/"]')).not.toBeNull();
  });

  it("shows the viewer's score pressed among 0 to 10, and lights its band", async () => {
    const { screen } = await renderView(lasanha({ viewerScore: 8 }));

    const buttons = Array.from(screen.querySelectorAll(`${SCORE_GROUP} button`)).map(text);
    expect(buttons).toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
    expect(pressedScores(screen)).toEqual(["8"]);
    expect(litBand(screen)).toBe("😍 8 to 10");
  });

  describe("rating", () => {
    it("shows the new score at once, before the save finishes", async () => {
      const { screen, userEvent } = await renderView(lasanha({ viewerScore: 8 }));

      const handled = click(userEvent, scoreButton(screen, 3));
      await saveAsked(rateCalls, 1);

      await eventually(() => {
        expect(pressedScores(screen)).toEqual(["3"]);
      });
      expect(rateCalls.map((call) => call.input)).toEqual([3]);
      expect(litBand(screen)).toBe("🤢 0 to 4");
      rateCalls[0]?.settle(true);
      await handled.done;
    });

    it("keeps the new score once it is saved", async () => {
      const { screen, userEvent } = await renderView(lasanha({ viewerScore: 8 }));

      const handled = click(userEvent, scoreButton(screen, 6));
      await saveAsked(rateCalls, 1);
      rateCalls[0]?.settle(true);
      await handled.done;
      await sleep(50);

      expect(pressedScores(screen)).toEqual(["6"]);
      expect(screen.querySelector("[role=alert]") ?? null).toBeNull();
    });

    it("goes back to the earlier score and says so when the save fails", async () => {
      const { screen, userEvent } = await renderView(lasanha({ viewerScore: 8 }));

      const handled = click(userEvent, scoreButton(screen, 2));
      await saveAsked(rateCalls, 1);
      rateCalls[0]?.settle(false);
      await handled.done;

      await eventually(() => {
        expect(pressedScores(screen)).toEqual(["8"]);
      });
      expect(text(get(screen, "[role=alert]"))).toContain("Couldn't save your score");
    });

    it("saves one score at a time, sending only the latest tap once the save before ends", async () => {
      const { screen, userEvent } = await renderView(lasanha({ viewerScore: null }));

      const first = click(userEvent, scoreButton(screen, 5));
      await saveAsked(rateCalls, 1);
      const second = click(userEvent, scoreButton(screen, 3));
      const third = click(userEvent, scoreButton(screen, 9));
      await eventually(() => {
        expect(pressedScores(screen)).toEqual(["9"]);
      });
      // Nothing more goes out while 5 is being saved, so the API gets the scores in order.
      expect(rateCalls).toHaveLength(1);

      rateCalls[0]?.settle(false);
      await saveAsked(rateCalls, 2);
      rateCalls[1]?.settle(true);
      await Promise.all([first.done, second.done, third.done]);
      await sleep(50);

      expect(rateCalls.map((call) => call.input)).toEqual([5, 9]);
      expect(pressedScores(screen)).toEqual(["9"]);
      expect(screen.querySelector("[role=alert]") ?? null).toBeNull();
    });

    it("goes back to the last saved score, not the first one, when a later save fails", async () => {
      const { screen, userEvent } = await renderView(lasanha({ viewerScore: 8 }));

      const first = click(userEvent, scoreButton(screen, 5));
      await saveAsked(rateCalls, 1);
      const second = click(userEvent, scoreButton(screen, 9));
      rateCalls[0]?.settle(true);
      await saveAsked(rateCalls, 2);
      rateCalls[1]?.settle(false);
      await Promise.all([first.done, second.done]);

      // 5 is what the API holds now.
      await eventually(() => {
        expect(pressedScores(screen)).toEqual(["5"]);
      });
      expect(text(get(screen, "[role=alert]"))).toContain("Couldn't save your score");
    });
  });

  describe("fed up", () => {
    it("marks the viewer fed up and shows until when", async () => {
      const { screen, userEvent } = await renderView(lasanha());
      expect(fedUpButton(screen).getAttribute("aria-pressed")).toBe("false");

      const handled = click(userEvent, fedUpButton(screen));
      await saveAsked(fedUpCalls, 1);
      fedUpCalls[0]?.settle({ ok: true, until: "2026-12-22" });
      await handled.done;

      expect(fedUpCalls.map((call) => call.input)).toEqual([true]);
      await eventually(() => {
        const after = fedUpButton(screen);
        expect(after.getAttribute("aria-pressed")).toBe("true");
        expect(text(after)).toBe("🤢 Fed up until December 22 · Undo");
      });
    });

    it("undoes the mark", async () => {
      const { screen, userEvent } = await renderView(lasanha({ viewerFedUpUntil: "2026-12-22" }));

      const handled = click(userEvent, fedUpButton(screen));
      await saveAsked(fedUpCalls, 1);
      fedUpCalls[0]?.settle({ ok: true, until: null });
      await handled.done;

      expect(fedUpCalls.map((call) => call.input)).toEqual([false]);
      await eventually(() => {
        expect(fedUpButton(screen).getAttribute("aria-pressed")).toBe("false");
      });
    });

    it("leaves the mark as it was and says so when saving fails", async () => {
      const { screen, userEvent } = await renderView(lasanha());

      const handled = click(userEvent, fedUpButton(screen));
      await saveAsked(fedUpCalls, 1);
      fedUpCalls[0]?.settle({ ok: false });
      await handled.done;

      await eventually(() => {
        expect(text(get(screen, "[role=alert]"))).toContain("Couldn't save");
      });
      expect(fedUpButton(screen).getAttribute("aria-pressed")).toBe("false");
    });
  });

  describe("Family scores", () => {
    it("lists each member's score or fed up mark, then the viewer as You", async () => {
      const { screen } = await renderView(
        lasanha({
          viewerScore: 7,
          otherMembers: [
            { userId: "a", name: "Ana", score: 9, fedUp: false },
            { userId: "b", name: "Bruno", score: null, fedUp: true },
            { userId: "c", name: "Caio", score: 2, fedUp: true },
            { userId: "x", name: null, score: 5, fedUp: false },
          ],
        }),
      );

      expect(memberRows(screen)).toEqual([
        "Ana: 😍 9",
        "Bruno: 🤢 Fed up",
        "Caio: 🤢 2, 🤢 Fed up",
        "Former member: 😐 5",
        "You: 😐 7",
      ]);
    });

    it("shows the viewer without a score when they haven't scored the dish", async () => {
      const { screen } = await renderView(lasanha({ viewerScore: null }));

      expect(memberRows(screen)).toEqual(["You: no score"]);
    });
  });

  it("says the dish doesn't exist, with a way back to the dishes", async () => {
    const { screen } = await renderView({ ok: false, reason: "notFound" });

    expect(text(screen.querySelector("h1"))).toBe("Dish not found");
    expect(screen.querySelector('a[href="/dishes/"]')).not.toBeNull();
  });

  it("says the dish couldn't be loaded when the API fails", async () => {
    const { screen } = await renderView({ ok: false, reason: "error" });

    expect(screen.textContent).toContain("Couldn't load the dish");
  });
});
