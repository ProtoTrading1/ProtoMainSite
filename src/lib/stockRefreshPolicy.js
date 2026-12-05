export const AUTOMATIC_STOCK_REFRESH_MS = 15 * 60 * 1000;

// Focus and visibility events share one clock; returning to a tab is not a
// reason to repeat an observation that is still inside the agreed interval.
export function createStockRefreshGate({now = Date.now, initialAt = null} = {}) {
  let last = initialAt;
  return ({force = false} = {}) => {
    const time = now();
    if (!force && last !== null && time - last < AUTOMATIC_STOCK_REFRESH_MS) return false;
    last = time;
    return true;
  };
}
