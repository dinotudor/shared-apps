import { component$, Slot } from "@qwik.dev/core";
import { useLabels } from "../labels.ts";
import type { DesignSystemLabels } from "../labels.ts";
import { Icon, type IconName } from "./Icon.tsx";
import styles from "./Alert.module.css";

export const AlertVariant = { Warning: "warning", Info: "info", Success: "success" } as const;
export type AlertVariant = (typeof AlertVariant)[keyof typeof AlertVariant];

// Each variant has its own icon, and the icon names it, so the meaning does not
// depend on colour.
const VARIANTS: Record<AlertVariant, { icon: IconName; label: keyof DesignSystemLabels }> = {
  warning: { icon: "alert", label: "warning" },
  info: { icon: "info", label: "information" },
  success: { icon: "check", label: "success" },
};

export type AlertProps = {
  variant: AlertVariant;
  title?: string;
};

/** A persistent, inline message. For a transient confirmation use Toast. */
export const Alert = component$<AlertProps>(({ variant, title }) => {
  const labels = useLabels();
  return (
    <div class={[styles.alert, styles[variant]]}>
      <Icon name={VARIANTS[variant].icon} size={20} label={labels[VARIANTS[variant].label]} />
      <div class={styles.content}>
        {title && <p class={styles.title}>{title}</p>}
        <div class={styles.body}>
          <Slot />
        </div>
      </div>
    </div>
  );
});
