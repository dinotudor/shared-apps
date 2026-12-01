import { component$ } from "@qwik.dev/core";
import { useLabels } from "../labels.ts";
import { Logo } from "./Logo.tsx";
import styles from "./LoadingState.module.css";

export type LoadingStateProps = {
  /** What is being loaded. The default is labels.loading, the guide's copy. */
  label?: string;
  /** How many placeholder blocks to show below the label. */
  blocks?: number;
};

/**
 * A page or section waiting for data: the logo mark, a short label and placeholder
 * blocks (the guide's loading state). The label is a polite status, so screen
 * readers announce it once without interrupting; the blocks are decoration.
 */
export const LoadingState = component$<LoadingStateProps>(({ label, blocks = 2 }) => {
  const labels = useLabels();
  return (
    <div class={styles.loading} role="status">
      <span class={styles.visual}>
        <Logo variant="mark" height={40} decorative />
      </span>
      <p class={styles.label}>{label ?? labels.loading}</p>
      <div class={styles.skeleton} aria-hidden="true">
        {Array.from({ length: blocks }, (_, index) => (
          <div key={index} class={styles.skeleton} />
        ))}
      </div>
    </div>
  );
});
