/** Ease-out cubic as a cubic-bezier (x1, y1, x2, y2): the dashboard's one curve (spec §8.2). */
const EASE_X1 = 0.33;
const EASE_X2 = 0.68;
export const EASE_OUT_CUBIC = [EASE_X1, 1, EASE_X2, 1] as const;
