import { component$ } from "@qwik.dev/core";
import { useLabels } from "../labels.ts";
import { Icon } from "./Icon.tsx";
import styles from "./Alert.module.css";

/**
 * Shown while the device has no connection. The copy (labels.offlineTitle and offlineBody)
 * comes from brief section 10 and has no humour. It looks like a warning Alert with the offline icon.
 *
 * Render it inside a live region (role="status") that is already on the page, so screen
 * readers announce it when it appears: a region inserted with its content is often missed.
 */
export const OfflineNotice = component$(() => {
  const labels = useLabels();
  return (
    <div class={[styles.alert, styles.warning]}>
      <Icon name="offline" size={20} />
      <div class={styles.content}>
        <p class={styles.title}>{labels.offlineTitle}</p>
        <div class={styles.body}>{labels.offlineBody}</div>
      </div>
    </div>
  );
});
