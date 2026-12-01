import { describe, expect, it, vi } from "vitest";
import { Button, buttonClass } from "../src/index.ts";
import { get, render } from "./render.ts";
import styles from "../src/components/Button.module.css";

// Module scope: Qwik serializes values captured by $ handlers, so a local spy would be copied.
const onClick = vi.fn<() => void>();

describe("Button", () => {
  it.each(["primary", "secondary", "text", "danger"] as const)(
    "renders the %s variant as a non-submitting button",
    async (variant) => {
      const { screen } = await render(<Button variant={variant}>Save</Button>);
      const button = get(screen, "button");
      expect(button.classList.contains(styles[variant])).toBe(true);
      expect(button.getAttribute("type")).toBe("button");
      expect(button.textContent).toBe("Save");
    },
  );

  it("is primary by default", async () => {
    const { screen } = await render(<Button>Planejar</Button>);
    expect(get(screen, "button").classList.contains(styles.primary)).toBe(true);
  });

  it("submits forms when asked to", async () => {
    const { screen } = await render(<Button type="submit">Enviar</Button>);
    expect(get(screen, "button").getAttribute("type")).toBe("submit");
  });

  it("shows a decorative icon before the label", async () => {
    const { screen } = await render(<Button icon="plus">New dish</Button>);
    expect(get(screen, "button svg").getAttribute("aria-hidden")).toBe("true");
    expect(get(screen, "button use").getAttribute("href")).toMatch(/#i-plus$/);
  });

  it("can be disabled", async () => {
    const { screen } = await render(<Button disabled>Save</Button>);
    expect(get(screen, "button").hasAttribute("disabled")).toBe(true);
  });

  it("calls onClick$ when pressed", async () => {
    const { screen, userEvent } = await render(
      <Button
        onClick$={() => {
          onClick();
        }}
      >
        Save
      </Button>,
    );
    await userEvent(get(screen, "button"), "click");
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe("buttonClass", () => {
  it("styles a link with the same classes as a Button of that variant", async () => {
    const { screen } = await render(
      <a href="/dishes" class={buttonClass("secondary")}>
        Back
      </a>,
    );
    const link = get(screen, "a");
    expect(link.classList.contains(styles.button)).toBe(true);
    expect(link.classList.contains(styles.secondary)).toBe(true);
  });

  it("is primary by default", () => {
    expect(buttonClass().split(" ")).toContain(styles.primary);
  });
});
