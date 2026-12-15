// Ticket columns on the kitchen board at 1080p. Two rows always fit (see
// KitchenBoard's two-row cap), so the column count IS the wall's capacity:
// 5 → 10 tickets, 6 → 12, 7 → 14. More columns make each ticket narrower,
// never shorter, so a full 15-course menu still shows without scrolling.
// Seven is the floor of a readable ticket: ~265px still holds the header row,
// a 16-letter course name at wall size and the FIRE / SET / UNDO bar.
export const KITCHEN_COLUMN_OPTIONS = [5, 6, 7];

export function normalizeKitchenColumns(value) {
  const n = Number(value);
  return KITCHEN_COLUMN_OPTIONS.includes(n) ? n : KITCHEN_COLUMN_OPTIONS[0];
}
