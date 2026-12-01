import { createDOM } from "@qwik.dev/core/testing";
import { describe, expect, it } from "vitest";
import { DishCard } from "../src/components/DishCard.tsx";
import type { DishListItem, DishRatings } from "../src/dishes/model.ts";
import styles from "../src/components/DishCard.module.css";

const moqueca: DishListItem = { id: "d1", name: "Moqueca", ratings: null, photoUrl: null };

const rated = (ratings: Partial<DishRatings>): DishListItem => ({
  ...moqueca,
  ratings: { timesCooked: 3, averageScore: 6.5, viewerScore: 7, fedUp: [], ...ratings },
});

const renderCard = async (dish: DishListItem) => {
  const dom = await createDOM();
  await dom.render(<DishCard dish={dish} />);
  const link = dom.screen.querySelector("a");
  if (!link) throw new Error("the card has no link");
  return link;
};

const text = (element: Element | null | undefined) =>
  element?.textContent.replace(/\s+/g, " ").trim();

/** The element's text with the parts matching `selector` left out. */
const textWithout = (element: Element | null | undefined, selector: string) => {
  if (!element) return undefined;
  // A clone of an element is an element; the test DOM has no global Element to check with.
  const copy = element.cloneNode(true) as Element;
  // Array.from: for some selectors the test DOM's NodeList has no forEach.
  Array.from(copy.querySelectorAll(selector)).forEach((part) => {
    part.remove();
  });
  return text(copy);
};

/** What a sighted user reads: the text without the parts only screen readers get. */
const visibleText = (element: Element | null | undefined) =>
  textWithout(element, ".visuallyHidden");

/** What a screen reader reads: the text without the parts hidden from it. */
const spokenText = (element: Element | null | undefined) =>
  textWithout(element, '[aria-hidden="true"]');

describe("DishCard", () => {
  it("links to the dish, named by the dish's name", async () => {
    const link = await renderCard(moqueca);

    expect(link.getAttribute("href")).toBe("/dishes/d1/");
    expect(text(link.querySelector(`.${styles.name}`))).toBe("Moqueca");
  });

  it("shows a decorative photo placeholder while the dish has no photo", async () => {
    const link = await renderCard(moqueca);

    const photo = link.querySelector(`.${styles.photo}`);
    expect(photo?.getAttribute("aria-hidden")).toBe("true");
    expect(photo?.querySelector("img")).toBeFalsy();
  });

  it("shows the dish's photo when it has one, as decoration next to its name", async () => {
    const link = await renderCard({ ...moqueca, photoUrl: "/photos/d1.webp" });

    const img = link.querySelector(`.${styles.photo} img`);
    expect(img?.getAttribute("src")).toBe("/photos/d1.webp");
    expect(img?.getAttribute("alt")).toBe("");
  });

  it("shows no ratings line until ratings are available", async () => {
    const link = await renderCard(moqueca);

    expect(link.querySelector(`.${styles.meta}`)).toBeFalsy();
    expect(link.querySelector(`.${styles.face}`)).toBeFalsy();
  });

  it("shows times cooked, the average score and the viewer's score", async () => {
    const link = await renderCard(rated({ timesCooked: 11, averageScore: 8.9, viewerScore: 9 }));

    expect(text(link.querySelector(`.${styles.meta}`))).toBe("Cooked 11× · everyone 8.9 · you 9");
  });

  it("shows a dash for the viewer's score when they haven't scored the dish", async () => {
    const link = await renderCard(rated({ viewerScore: null }));

    const meta = link.querySelector(`.${styles.meta}`);
    expect(visibleText(meta)).toBe("Cooked 3× · everyone 6.5 · you –");
    // A screen reader would read the lone dash as "dash", or skip it.
    expect(spokenText(meta)).toBe("Cooked 3× · everyone 6.5 · you haven't scored it");
  });

  it("says so when nobody has scored a cooked dish", async () => {
    const link = await renderCard(rated({ averageScore: null, viewerScore: null }));

    expect(visibleText(link.querySelector(`.${styles.meta}`))).toBe(
      "Cooked 3× · no scores yet · you –",
    );
    expect(link.querySelector(`.${styles.face}`)).toBeFalsy();
  });

  it("calls a dish nobody has cooked new, with the 🆕 face", async () => {
    const link = await renderCard(rated({ timesCooked: 0, averageScore: null, viewerScore: null }));

    expect(text(link.querySelector(`.${styles.meta}`))).toBe("New · not cooked yet");
    const face = link.querySelector(`.${styles.face}`);
    expect(text(face)).toBe("🆕");
    expect(face?.getAttribute("aria-hidden")).toBe("true");
  });

  // Brief 3.2's bands are whole scores (0–4, 5–7, 8–10); an average takes the band of the
  // nearest whole score, as the prototype does.
  it.each([
    [4.4, "🤢"],
    [4.5, "😐"],
    [7.4, "😐"],
    [7.5, "😍"],
  ])("shows the emoji for an average score of %d", async (averageScore, emoji) => {
    const link = await renderCard(rated({ averageScore }));

    const face = link.querySelector(`.${styles.face}`);
    expect(text(face)).toBe(emoji);
    // The average is in the text already; the emoji only repeats it.
    expect(face?.getAttribute("aria-hidden")).toBe("true");
  });

  it("notes each member who is fed up with the dish", async () => {
    const link = await renderCard(rated({ fedUp: ["Alex", "Sam"] }));

    const notes = Array.from(link.querySelectorAll(`.${styles.fedUp}`));
    expect(notes.map(text)).toEqual(["🤢 Alex is fed up", "🤢 Sam is fed up"]);
  });

  it("shows no fed-up note when nobody is fed up", async () => {
    const link = await renderCard(rated({ fedUp: [] }));

    expect(link.querySelector(`.${styles.fedUp}`)).toBeFalsy();
  });
});
