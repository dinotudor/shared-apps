/**
 * The emoji for a Score or an Average score (brief 3.2): 🤢 0–4, 😐 5–7, 😍 8–10. The bands
 * are whole scores, so an average takes the band of the nearest one, as the prototype
 * does: 7.5 rounds to 8 and gets 😍.
 */
export const scoreEmoji = (score: number): string => {
  if (score < 4.5) return "🤢";
  if (score < 7.5) return "😐";
  return "😍";
};

/** An Average score as screens show it: "8.9" in English, "8,9" in Portuguese. */
export const formatAverage = (value: number, locale: string): string =>
  new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(
    value,
  );

/** The three bands of brief 3.2, lowest first, for the legend under the score buttons. */
export const SCORE_BANDS = [
  { emoji: "🤢", from: 0, to: 4 },
  { emoji: "😐", from: 5, to: 7 },
  { emoji: "😍", from: 8, to: 10 },
] as const;
