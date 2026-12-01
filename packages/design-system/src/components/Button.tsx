import { component$, Slot, type PropsOf } from "@qwik.dev/core";
import { Icon, type IconName } from "./Icon.tsx";
import styles from "./Button.module.css";

export const ButtonVariant = {
  Primary: "primary",
  Secondary: "secondary",
  Text: "text",
  Danger: "danger",
} as const;
export type ButtonVariant = (typeof ButtonVariant)[keyof typeof ButtonVariant];

export type ButtonProps = PropsOf<"button"> & {
  /** primary: the one main action on a screen. danger: destructive, never the default. */
  variant?: ButtonVariant;
  /** Decorative icon before the label. */
  icon?: IconName;
};

/**
 * The classes that style an element as a Button. For a link that looks like a button, where
 * a `<button>` would be the wrong element (navigation, not an action).
 */
export const buttonClass = (variant: ButtonVariant = "primary"): string =>
  `${styles.button} ${styles[variant]}`;

export const Button = component$<ButtonProps>(
  ({ variant = "primary", icon, type = "button", class: className, ...rest }) => (
    <button {...rest} type={type} class={[buttonClass(variant), className]}>
      {icon && <Icon name={icon} size={20} />}
      <Slot />
    </button>
  ),
);
