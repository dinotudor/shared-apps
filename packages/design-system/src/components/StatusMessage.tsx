import { component$, Slot } from "@qwik.dev/core";
import { Icon, type IconName } from "./Icon.tsx";
import { Logo } from "./Logo.tsx";
import styles from "./StatusMessage.module.css";

export type StatusMessageProps = {
  title: string;
  /** A decorative icon. Without one, the logo mark is shown (brief section 10). */
  icon?: IconName;
  /** 1 when the message is the whole page (a 404 page), 2 or 3 inside a page. */
  level?: 1 | 2 | 3;
};

/**
 * A centred message for a page or section with nothing to show: not found, empty,
 * error or offline. The body goes in the default slot, and a button or link in the
 * "action" slot.
 */
export const StatusMessage = component$<StatusMessageProps>(({ title, icon, level = 2 }) => {
  const Heading = `h${String(level)}` as "h2";
  return (
    <div class={styles.status}>
      <span class={styles.visual}>
        {icon ? <Icon name={icon} /> : <Logo variant="mark" height={40} decorative />}
      </span>
      <Heading class={styles.title}>{title}</Heading>
      <div class={styles.body}>
        <Slot />
      </div>
      <div class={styles.action}>
        <Slot name="action" />
      </div>
    </div>
  );
});
