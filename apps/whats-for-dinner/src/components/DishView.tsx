import { component$, getLocale, useSignal } from "@qwik.dev/core";
import type { QRL, Signal } from "@qwik.dev/core";
import { _ } from "compiled-i18n";
import { Alert, Avatar, buttonClass, Icon, StatusMessage } from "@shared-apps/design-system";
import type { DishDetail, DishPage, FamilyScore, FedUpResult } from "../dishes/model.ts";
import { DISHES_PATH, dishEditPath } from "../dishes/paths.ts";
import { formatAverage, SCORE_BANDS, scoreEmoji } from "../dishes/score.ts";
import { formatDate } from "../i18n/dates.ts";
import { SOURCE_LOCALE } from "../i18n/locale.ts";
import type { Locale } from "../i18n/locale.ts";
import { AnyLink } from "./AnyLink.tsx";
import type { LinkComponent } from "./AnyLink.tsx";
import styles from "./DishView.module.css";

export type DishViewProps = {
  page: DishPage;
  link?: LinkComponent;
  /** Saves the viewer's Score. Resolves to whether it was saved. */
  onRate$: QRL<(score: number) => Promise<boolean>>;
  /** Marks the viewer Fed up with the dish, or undoes it. */
  onFedUp$: QRL<(fedUp: boolean) => Promise<FedUpResult>>;
};

const SCORES = Array.from({ length: 11 }, (_unused, score) => score);

/**
 * "December 22" or "22 de dezembro". A Fed up day is a calendar day, not an instant, so it
 * is read and shown in UTC and never moves to the day before.
 */
const formatDay = (day: string, locale: Locale): string =>
  formatDate(
    new Date(`${day}T12:00:00Z`),
    { locale, timeZone: "UTC" },
    {
      day: "numeric",
      month: "long",
    },
  );

/** A score with its emoji, such as "😍 9". The emoji only repeats the number. */
const ScoreTag = component$<{ score: number }>(({ score }) => (
  <span data-tag class={[styles.tag, styles.scoreTag]}>
    <span aria-hidden="true">{scoreEmoji(score)}</span> {score}
  </span>
));

const FedUpTag = component$(() => (
  <span data-tag class={[styles.tag, styles.fedUpTag]}>
    <span aria-hidden="true">🤢</span> {_`Fed up`}
  </span>
));

/**
 * The 0–10 buttons and the band legend. The new score shows at once, before it is saved;
 * if saving fails it goes back to the score before. Only the latest tap's result counts, so
 * a slow failure can't undo a newer score.
 */
const ScoreSelector = component$<{
  score: Signal<number | null>;
  onRate$: DishViewProps["onRate$"];
}>(({ score, onRate$ }) => {
  const failed = useSignal(false);
  const latest = useSignal(0);
  const saved = useSignal(score.value);
  const current = score.value;
  return (
    <section class={styles.card} aria-labelledby="my-score">
      <h2 id="my-score" class={styles.cardTitle}>
        {_`My score`}
      </h2>
      <div class={styles.scale} role="group" aria-label={_`My score, 0 to 10`}>
        {SCORES.map((value) => (
          <button
            key={value}
            type="button"
            class={styles.scoreButton}
            aria-pressed={current === value ? "true" : "false"}
            onClick$={async () => {
              const request = latest.value + 1;
              latest.value = request;
              failed.value = false;
              score.value = value;
              const ok = await onRate$(value);
              if (request !== latest.value) return;
              if (ok) {
                saved.value = value;
              } else {
                score.value = saved.value;
                failed.value = true;
              }
            }}
          >
            {value}
          </button>
        ))}
      </div>
      <ul class={styles.bands}>
        {SCORE_BANDS.map(({ emoji, from, to }) => {
          const on = current !== null && current >= from && current <= to;
          return (
            <li key={emoji} data-band class={styles.band} aria-current={on ? "true" : undefined}>
              {`${emoji} ${_`${from} to ${to}`}`}
            </li>
          );
        })}
      </ul>
      {failed.value && (
        <div role="alert">
          <Alert variant="warning" title={_`Couldn't save your score`}>
            {_`Please try again in a moment.`}
          </Alert>
        </div>
      )}
    </section>
  );
});

/** The Fed up toggle, with the day it ends. It waits for the API, which sets that day. */
const FedUpToggle = component$<{
  until: Signal<string | null>;
  onFedUp$: DishViewProps["onFedUp$"];
  locale: Locale;
}>(({ until, onFedUp$, locale }) => {
  const busy = useSignal(false);
  const failed = useSignal(false);
  const active = until.value !== null;
  return (
    <div class={styles.fedUp}>
      <button
        type="button"
        data-fed-up
        class={[buttonClass("secondary"), styles.fedUpButton]}
        aria-pressed={active ? "true" : "false"}
        disabled={busy.value}
        onClick$={async () => {
          busy.value = true;
          failed.value = false;
          const result = await onFedUp$(!active);
          busy.value = false;
          if (result.ok) until.value = result.until;
          else failed.value = true;
        }}
      >
        <span aria-hidden="true">🤢</span>{" "}
        {until.value === null
          ? _`Fed up`
          : _`Fed up until ${formatDay(until.value, locale)} · Undo`}
      </button>
      <p class={styles.hint}>
        {active
          ? _`The dish leaves your suggestions for 3 weeks.`
          : _`Leaves your suggestions for 3 weeks. You can undo it.`}
      </p>
      {failed.value && (
        <div role="alert">
          <Alert variant="warning" title={_`Couldn't save`}>
            {_`Please try again in a moment.`}
          </Alert>
        </div>
      )}
    </div>
  );
});

const FamilyRow = component$<{ member: FamilyScore }>(({ member }) => {
  const name = member.name ?? _`Former member`;
  return (
    <li class={styles.familyRow}>
      <span aria-hidden="true">
        <Avatar name={name} size={32} />
      </span>
      <span data-name class={styles.familyName}>
        {name}
      </span>
      <span class={styles.tags}>
        {member.score !== null && <ScoreTag score={member.score} />}
        {member.fedUp && <FedUpTag />}
      </span>
    </li>
  );
});

const Dish = component$<{ dish: DishDetail } & Omit<DishViewProps, "page">>(
  ({ dish, link, onRate$, onFedUp$ }) => {
    const locale = getLocale(SOURCE_LOCALE) as Locale;
    // The viewer's own score and mark live here, so the "You" row follows the buttons.
    const score = useSignal(dish.viewerScore);
    const fedUpUntil = useSignal(dish.viewerFedUpUntil);
    const meta = [
      dish.createdBy === null ? null : _`Created by ${dish.createdBy}`,
      // STUB(#27): Times cooked comes with meals.
      dish.averageScore === null
        ? _`no scores yet`
        : _`everyone ${formatAverage(dish.averageScore, locale)}`,
    ].filter((part) => part !== null);
    return (
      <div class="stack">
        <div class={styles.topBar}>
          <AnyLink link={link} href={DISHES_PATH} class={buttonClass("text")}>
            <Icon name="back" size={20} />
            {_`Dishes`}
          </AnyLink>
          <AnyLink
            link={link}
            href={dishEditPath(dish.id)}
            class={[buttonClass("text"), styles.iconLink]}
            aria-label={_`Edit dish`}
          >
            <Icon name="edit" size={20} />
          </AnyLink>
        </div>

        {/* Decorative: the heading says which dish this is. */}
        <div class={styles.photo} aria-hidden="true">
          {dish.photoUrl ? (
            <img src={dish.photoUrl} alt="" width={640} height={360} />
          ) : (
            <Icon name="image" />
          )}
        </div>

        <div>
          <h1 class={styles.name}>{dish.name}</h1>
          <p class={styles.meta}>{meta.join(" · ")}</p>
        </div>

        <ScoreSelector score={score} onRate$={onRate$} />
        <FedUpToggle until={fedUpUntil} onFedUp$={onFedUp$} locale={locale} />

        <section aria-labelledby="family-scores">
          <h2 id="family-scores" class={styles.label}>
            {_`Family scores`}
          </h2>
          <ul class={styles.family} data-family>
            {dish.family.map((member) => (
              <FamilyRow key={member.userId} member={member} />
            ))}
            <li class={styles.familyRow}>
              <span aria-hidden="true">
                <Avatar name={_`You`} size={32} />
              </span>
              <span data-name class={styles.familyName}>{_`You`}</span>
              <span class={styles.tags}>
                {score.value === null ? (
                  <span data-tag class={styles.tag}>
                    {_`no score`}
                  </span>
                ) : (
                  <ScoreTag score={score.value} />
                )}
                {fedUpUntil.value !== null && <FedUpTag />}
              </span>
            </li>
          </ul>
        </section>

        <section aria-labelledby="ingredients">
          <h2 id="ingredients" class={styles.label}>
            {_`Ingredients`}
          </h2>
          {dish.ingredients.length === 0 ? (
            <p class={styles.empty}>{_`No ingredients yet.`}</p>
          ) : (
            <ul class={styles.ingredients} data-ingredients>
              {dish.ingredients.map((item) => (
                <li key={item.id}>
                  {item.name}
                  {item.quantity && <span class={styles.quantity}> {item.quantity}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="instructions">
          <h2 id="instructions" class={styles.label}>
            {_`Instructions`}
          </h2>
          {dish.instructions ? (
            <p class={styles.instructions}>{dish.instructions}</p>
          ) : (
            <p class={styles.empty}>{_`No instructions yet. Tap edit to write them.`}</p>
          )}
        </section>
      </div>
    );
  },
);

/**
 * The Dish page (wireframe 5): the dish, the viewer's score and Fed up mark, the family's
 * scores, ingredients and instructions, with not-found and error states.
 */
export const DishView = component$<DishViewProps>(({ page, link, onRate$, onFedUp$ }) => {
  // Keyed by dish, so the viewer's score and mark start over if the dish changes.
  if (page.ok) {
    return (
      <Dish key={page.dish.id} dish={page.dish} link={link} onRate$={onRate$} onFedUp$={onFedUp$} />
    );
  }
  if (page.reason === "notFound") {
    return (
      <StatusMessage icon="dishes" title={_`Dish not found`} level={1}>
        {_`It may have been deleted.`}
        <AnyLink q:slot="action" link={link} href={DISHES_PATH} class={buttonClass("secondary")}>
          {_`Back to dishes`}
        </AnyLink>
      </StatusMessage>
    );
  }
  // No humour in errors (brief 10).
  return (
    <div class="stack">
      <h1 class="visuallyHidden">{_`Dish`}</h1>
      <Alert variant="warning" title={_`Couldn't load the dish`}>
        {_`Please try again in a moment.`}
      </Alert>
      <AnyLink link={link} href={DISHES_PATH} class={buttonClass("secondary")}>
        {_`Back to dishes`}
      </AnyLink>
    </div>
  );
});
