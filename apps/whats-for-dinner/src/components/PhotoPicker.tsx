import { component$, useSignal } from "@qwik.dev/core";
import { _ } from "compiled-i18n";
import { Icon } from "@shared-apps/design-system";
import styles from "./PhotoPicker.module.css";

export type PhotoPickerProps = {
  /** The dish's saved photo; null when it has none (always, until #23). */
  photoUrl: string | null;
};

/**
 * The dish's photo (wireframe 6): a tap target that opens the phone's camera or gallery,
 * and a preview of the picked photo.
 *
 * STUB(#23): nothing is uploaded yet. The input has no `name`, so the photo stays in the
 * browser and the form never sends it. #23 decides how it travels (a `name` and a
 * multipart form, or a direct upload to object storage) and reads the file from here.
 */
export const PhotoPicker = component$<PhotoPickerProps>(({ photoUrl }) => {
  const preview = useSignal<string | null>(null);
  const shown = preview.value ?? photoUrl;

  return (
    <div class={styles.picker}>
      <label class={styles.target}>
        {shown ? (
          <img class={styles.photo} src={shown} alt="" width={360} height={160} />
        ) : (
          <Icon name="camera" size={24} />
        )}
        <span class={styles.label}>{shown ? _`Change photo` : _`Add photo`}</span>
        <input
          class="visuallyHidden"
          type="file"
          accept="image/*"
          onChange$={(_event, input) => {
            const file = input.files?.[0];
            if (!file) return;
            // Frees the previous preview's memory; the page keeps only one.
            if (preview.value) URL.revokeObjectURL(preview.value);
            preview.value = URL.createObjectURL(file);
          }}
        />
      </label>
      <p class={styles.hint}>{_`Photos are saved from a later version.`}</p>
    </div>
  );
});
