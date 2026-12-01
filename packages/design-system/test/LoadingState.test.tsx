import { describe, expect, it } from "vitest";
import { LoadingState } from "../src/index.ts";
import { all, get, render } from "./render.ts";
import styles from "../src/components/LoadingState.module.css";

describe("LoadingState", () => {
  it("announces the guide's loading copy politely, with the logo mark as decoration", async () => {
    const { screen } = await render(<LoadingState />);
    const loading = get(screen, `.${styles.loading}`);
    expect(loading.getAttribute("role")).toBe("status");
    expect(get(loading, `.${styles.label}`).textContent).toBe("Thinking about dinner…");
    const images = all<HTMLImageElement>(loading, "img");
    expect(images.length).toBeGreaterThan(0);
    expect(images.every((image) => image.getAttribute("alt") === "")).toBe(true);
  });

  it("shows placeholder blocks hidden from screen readers", async () => {
    const { screen } = await render(<LoadingState blocks={3} />);
    const skeleton = get(screen, `.${styles.skeleton}`);
    expect(skeleton.getAttribute("aria-hidden")).toBe("true");
    expect(all(skeleton, `.${styles.bar}`)).toHaveLength(3);
    // The container and its blocks are styled apart: only the blocks are grey bars.
    expect(skeleton.classList.contains(styles.bar)).toBe(false);
  });

  it("accepts a different label", async () => {
    const { screen } = await render(<LoadingState label="Loading dishes…" />);
    expect(get(screen, `.${styles.label}`).textContent).toBe("Loading dishes…");
  });
});
