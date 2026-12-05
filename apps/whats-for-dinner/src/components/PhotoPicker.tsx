import { component$, getLocale, useId, useSignal } from "@qwik.dev/core";
import { _ } from "compiled-i18n";
import { Checkbox, Icon } from "@shared-apps/design-system";
import { formatPhotoLimit, MAX_PHOTO_BYTES, PhotoError } from "../dishes/dishForm.ts";
import { SOURCE_LOCALE } from "../i18n/locale.ts";
import styles from "./PhotoPicker.module.css";

export type PhotoPickerProps = {
  /** The dish's saved photo; null when it has none. */
  photoUrl: string | null;
  /** Why the last photo wasn't saved; absent when it was, or none was sent. */
  error?: PhotoError | undefined;
};

/** The photo limit in the locale being rendered. Call it while rendering. */
const photoLimit = () => formatPhotoLimit(getLocale(SOURCE_LOCALE));

// A function, not a constant: messages are translated per render (docs/adr/0009).
export const photoErrorMessage = (error: PhotoError): string => {
  switch (error) {
    case PhotoError.TooLarge:
      return _`This photo is over ${photoLimit()}. Choose a smaller one.`;
    case PhotoError.Unsupported:
      return _`This file isn't a photo the app can read. Use a JPEG, PNG, WebP or HEIC photo.`;
    case PhotoError.Failed:
      return _`Couldn't save the photo. Please try again in a moment.`;
  }
};

/**
 * The dish's photo (wireframe 6): a tap target that opens the phone's camera or gallery,
 * and a preview of the picked photo. The file posts with the dish's form as `photo`, and
 * Remove photo as `removePhoto` (server/dishForm.ts). Both work without JavaScript; with
 * it, a photo over 5 MB is refused at once, before the upload.
 */
export const PhotoPicker = component$<PhotoPickerProps>(({ photoUrl, error }) => {
  const preview = useSignal<string | null>(null);
  const removing = useSignal(false);
  const tooLarge = useSignal(false);
  // The image the browser couldn't draw, such as a HEIC photo in Chrome.
  const unpreviewable = useSignal<string | null>(null);
  const messageId = useId();
  const shownError = tooLarge.value ? PhotoError.TooLarge : error;
  const picked = preview.value ?? (removing.value ? null : photoUrl);
  const shown = picked === unpreviewable.value ? null : picked;
  const noPreview = picked !== null && shown === null;

  return (
    <div class={styles.picker}>
      <label class={styles.target}>
        {shown ? (
          <img
            class={styles.photo}
            src={shown}
            alt=""
            width={640}
            height={480}
            onError$={() => {
              unpreviewable.value = shown;
            }}
          />
        ) : (
          <Icon name="camera" size={24} />
        )}
        <span class={styles.label}>{picked ? _`Change photo` : _`Add photo`}</span>
        <input
          class="visuallyHidden"
          type="file"
          name="photo"
          // Not a list of types: with image/*, iPhones send a JPEG instead of HEIC.
          accept="image/*"
          aria-describedby={messageId}
          aria-invalid={shownError ? "true" : undefined}
          onChange$={(_event, input) => {
            const file = input.files?.[0];
            tooLarge.value = false;
            // Frees the previous preview's memory; the page keeps only one.
            if (preview.value) URL.revokeObjectURL(preview.value);
            preview.value = null;
            if (!file) return;
            if (file.size > MAX_PHOTO_BYTES) {
              // Cleared, so the form doesn't upload what the server would refuse.
              input.value = "";
              tooLarge.value = true;
              return;
            }
            preview.value = URL.createObjectURL(file);
          }}
        />
      </label>
      <p id={messageId} class={shownError ? styles.error : styles.hint}>
        {shownError
          ? photoErrorMessage(shownError)
          : noPreview
            ? _`This browser can't preview this photo. It's still saved with the dish.`
            : _`JPEG, PNG, WebP or HEIC, up to ${photoLimit()}.`}
      </p>
      {photoUrl && (
        <Checkbox
          name="removePhoto"
          label={_`Remove photo`}
          checked={removing.value}
          onChange$={(checked) => {
            removing.value = checked;
          }}
        />
      )}
    </div>
  );
});
