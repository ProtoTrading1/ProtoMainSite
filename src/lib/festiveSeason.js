/**
 * Festive look for the signed-in store: the banner above the catalogue and the
 * gift-wrapped product cards. It ends by itself at the start of 4 January 2027,
 * Cape Town time. To end it sooner, bring FESTIVE_SEASON_ENDS forward.
 */
export const FESTIVE_SEASON_ENDS = Date.parse('2027-01-04T00:00:00+02:00');

export function isFestiveSeason(now = Date.now()) {
  return now < FESTIVE_SEASON_ENDS;
}
