// Reviewed catch-up: showroom additions from the 30 days preceding 2 Dec 2026.
// This is a fixed rollout boundary, not an expiry window: future publications
// join automatically and stay in their original added-time sequence.
export const AUTOMATIC_SHOWROOM_ARRIVALS_FROM = '2026-11-02T00:00:00+02:00';
const automaticFrom = Date.parse(AUTOMATIC_SHOWROOM_ARRIVALS_FROM);

export function isNewShowroomArrival(row, now = Date.now()) {
  if (row?.is_new_arrival === true) return true;
  const addedAt = Date.parse(row?.created_at || '');
  return Number.isFinite(addedAt) && addedAt >= automaticFrom && addedAt <= now;
}
