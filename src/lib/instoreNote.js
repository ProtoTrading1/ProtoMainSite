import { MAX_ITEM_PREFERENCE_LENGTH } from '../../lib/item-preference.mjs';

export function instoreNoteState(value, choice) {
  // Removing control characters is intentional for customer-entered notes.
  // eslint-disable-next-line no-control-regex
  const note = String(value || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2060]/g, ' ').trim();
  const colour = String(choice || '').trim();
  const combined = colour && colour.toLowerCase() !== note.toLowerCase() ? colour + '; ' + note : note;
  const excess = Math.max(0, combined.length - MAX_ITEM_PREFERENCE_LENGTH);
  return { preference: note && !excess ? combined : '', excess };
}
