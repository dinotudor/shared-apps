import { component$, Slot, type PropsOf } from "@qwik.dev/core";
import { Icon } from "./Icon.tsx";
import styles from "./Chip.module.css";

export type ChipProps = Omit<PropsOf<"button">, "aria-pressed"> & {
  selected?: boolean;
};

/**
 * The class that styles a link as a Chip, for a choice that navigates (such as a sort kept in
 * the URL). Mark the current one with `aria-current="true"`; it then looks selected.
 */
export const chipClass = (): string => styles.chip;

/** A toggle for filters and choices. The selected state shows a check mark, not only colour. */
export const Chip = component$<ChipProps>(({ selected = false, class: className, ...rest }) => (
  <button {...rest} type="button" aria-pressed={selected} class={[chipClass(), className]}>
    {selected && <Icon name="check" size={16} />}
    <Slot />
  </button>
));
