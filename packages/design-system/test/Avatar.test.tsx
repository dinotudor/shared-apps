import { describe, expect, it } from "vitest";
import { Avatar } from "../src/index.ts";
import { get, render } from "./render.ts";
import styles from "../src/components/Avatar.module.css";

describe("Avatar", () => {
  it("shows up to two initials and is named after the person", async () => {
    const { screen } = await render(<Avatar name="Ana Maria Souza" />);
    const avatar = get(screen, `.${styles.avatar}`);
    expect(avatar.getAttribute("role")).toBe("img");
    expect(avatar.getAttribute("aria-label")).toBe("Ana Maria Souza");
    expect(avatar.textContent).toBe("AS");
    expect(avatar.classList.contains(styles.size32)).toBe(true);
  });

  it("uses one initial for a single name", async () => {
    const { screen } = await render(<Avatar name="ana" />);
    expect(get(screen, `.${styles.avatar}`).textContent).toBe("A");
  });

  it.each([
    ["\u00c9rica \u00c2ngelo", "\u00c9\u00c2"], // precomposed accents
    ["E\u0301rica A\u0302ngelo", "\u00c9\u00c2"], // combining accents, normalized
    ["\u{1F469}\u200D\u{1F373} Cozinha", "\u{1F469}\u200D\u{1F373}C"], // ZWJ emoji stays whole
    ["\u{1F1E7}\u{1F1F7} Brasil", "\u{1F1E7}\u{1F1F7}B"], // flag stays whole
  ])("takes whole characters for initials of %s", async (name, initials) => {
    const { screen } = await render(<Avatar name={name} />);
    expect(get(screen, `.${styles.avatar}`).textContent).toBe(initials);
  });

  it.each([24, 40, 56] as const)("renders at %i px", async (size) => {
    const { screen } = await render(<Avatar name="Ana" size={size} />);
    expect(get(screen, `.${styles.avatar}`).classList.contains(styles[`size${String(size)}`])).toBe(
      true,
    );
  });

  it("shows a photo when there is one", async () => {
    const { screen } = await render(<Avatar name="Ana" src="/ana.jpg" />);
    const img = get(screen, `.${styles.avatar} img`);
    expect(img.getAttribute("src")).toBe("/ana.jpg");
    expect(img.getAttribute("alt")).toBe("Ana");
  });
});
