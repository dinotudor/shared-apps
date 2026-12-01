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
    expect(all(skeleton, `.${styles.skeleton}`)).toHaveLength(3);
  });

  it("accepts a different label", async () => {
    const { screen } = await render(<LoadingState label="Loading dishes…" />);
    expect(get(screen, `.${styles.label}`).textContent).toBe("Loading dishes…");
  });
});
