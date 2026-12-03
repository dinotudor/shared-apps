import { DomainError, DomainErrorKind } from "@shared-apps/api-core";

/** No dish has this id, or it is a Deleted dish and history wasn't asked for. */
export class DishNotFoundError extends DomainError {
  override name = "DishNotFoundError";
  readonly code = "dish_not_found";
  readonly kind = DomainErrorKind.NotFound;
}

/** An edit names an ingredient id that isn't one of the dish's ingredients (docs/adr/0007). */
export class UnknownIngredientError extends DomainError {
  override name = "UnknownIngredientError";
  readonly code = "unknown_ingredient";
  readonly kind = DomainErrorKind.RuleViolated;
}

/** A dish photo over MAX_PHOTO_BYTES, or with more pixels than a phone camera takes. */
export class PhotoTooLargeError extends DomainError {
  override name = "PhotoTooLargeError";
  readonly code = "photo_too_large";
  readonly kind = DomainErrorKind.RuleViolated;
}

/** A dish photo that isn't a readable JPEG, PNG, WebP or HEIC image. */
export class UnsupportedPhotoError extends DomainError {
  override name = "UnsupportedPhotoError";
  readonly code = "unsupported_photo";
  readonly kind = DomainErrorKind.RuleViolated;
}
