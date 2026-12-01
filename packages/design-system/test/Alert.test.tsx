import { describe, expect, it } from "vitest";
import { Alert } from "../src/index.ts";
import { all, get, render } from "./render.ts";
import styles from "../src/components/Alert.module.css";

describe("Alert", () => {
  it.each([
    ["warning", "alert", "Warning"],
    ["info", "info", "Information"],
    ["success", "check", "Success"],
  ] as const)(
    "renders the %s variant with its own icon and a spoken name",
    async (variant, icon, spoken) => {
      const { screen } = await render(
        <Alert variant={variant} title="Missing ingredient">
          Sem arroz em casa.
        </Alert>,
      );
      const alert = get(screen, `.${styles.alert}`);
      expect(alert.classList.contains(styles[variant])).toBe(true);
      expect(get(alert, "use").getAttribute("href")).toMatch(new RegExp(`#i-${icon}$`));
      expect(get(alert, "svg").getAttribute("aria-label")).toBe(spoken);
      expect(get(alert, `.${styles.title}`).textContent).toBe("Missing ingredient");
      // A div, not a p, so block content stays valid HTML.
      expect(get(alert, `div.${styles.body}`).textContent).toBe("Sem arroz em casa.");
    },
  );

  it("can be just a line of text", async () => {
    const { screen } = await render(<Alert variant="info">No connection.</Alert>);
    expect(all(screen, `.${styles.title}`)).toHaveLength(0);
  });
});
