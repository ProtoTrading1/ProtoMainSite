import { MAX_ITEM_PREFERENCE_LENGTH } from '../../lib/item-preference.mjs';

// The broad Beads department also contains findings and finished jewellery.
export function requiresInstoreNote(product) {
  if (!product?.isExtendedRange) return false;
  const title = [product.title, product.name, product.originalDescription || product.description]
    .filter(Boolean).join(' ').replace(/_/g, ' ');
  if (/\b(?:bracelets?|necklaces?|earrings?|pendants?|keyrings?|beadcaps?|bead(?:ing)? (?:caps?|boards?|needles?|glue|wire|thread|tools?|mats?|organisers?|boxes|box))\b/i.test(title)) return false;
  if (/\b(?:seed\s*)?beads?\b/i.test(title)) return true;
  // Loose stone and freshwater bead lines are often labelled only by material.
  const sku = String(product.sku || product.code || product.id || '').trim();
  return /^861(?:30|31|25)\d{5}(?:-STD-1)?$/i.test(sku)
    && !/\b(?:charms?|connectors?|pins?|clasps?|chains?)\b/i.test(title);
}

export function instoreNoteState(value, choice) {
  // Removing control characters is intentional for customer-entered notes.
  // eslint-disable-next-line no-control-regex
  const note = String(value || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2060]/g, ' ').trim();
  const colour = String(choice || '').trim();
  const combined = colour && colour.toLowerCase() !== note.toLowerCase() ? colour + '; ' + note : note;
  const excess = Math.max(0, combined.length - MAX_ITEM_PREFERENCE_LENGTH);
  return { preference: note && !excess ? combined : '', excess };
}
