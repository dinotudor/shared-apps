import { describe, expect, it } from "vitest";
import { Card } from "../src/index.ts";
import { get, render } from "./render.ts";
import styles from "../src/components/Card.module.css";

describe("Card", () => {
  it("renders its content on a surface", async () => {
    const { screen } = await render(
      <Card>
        <h4>Feijoada</h4>
      </Card>,
    );
    const card = get(screen, `.${styles.card}`);
    expect(card.tagName.toLowerCase()).toBe("div");
    expect(get(card, "h4").textContent).toBe("Feijoada");
  });

  it("can be an article or a section for landmarks and lists", async () => {
    const { screen } = await render(<Card as="article">Dish</Card>);
    expect(get(screen, `.${styles.card}`).tagName.toLowerCase()).toBe("article");
  });
});
