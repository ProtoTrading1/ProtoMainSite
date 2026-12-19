import { relatedProducts } from './catalogueRelations.js';
import { colourControlFor } from '../../lib/catalogue-colour-controls.mjs';
// Match the customer's current intent against real result titles before
// introducing another product. Never use a related item as a search hit.
const groups = [
  [/\b(beads?|charms?|pendants?)\b/i, [/\b(beading wire|bead cord|elastic cord)\b/i, /\bjump rings?\b/i, /\b(lobster )?clasps?\b/i]],
  [/\b(notebooks?|exercise books?|journals?)\b/i, [/\bpencils?\b/i, /\b(ballpoint|gel) pens?\b/i, /\bhighlighters?\b/i]],
  [/\b(pencils?|crayons?)\b/i, [/\bsharpener[s]?\b/i, /\berasers?\b/i, /\bsketch pads?\b/i]],
  [/\b(printer paper|copy paper|photocopy paper|ream paper|rotatrim|navigator)\b/i, [/\bpaper clips?\b/i, /\bring binders?\b/i, /\bstaplers?\b/i]],
  [/\b(watercolou?rs?|acrylic paints?|paints?)\b/i, [/\bpaint brushes?\b|\bpaint brush\b/i, /\bpaint palettes?\b/i, /\bcanvas boards?\b/i]],
  [/\b(balloons?|baubles?)\b/i, [/\bcurling ribbon\b/i, /\bballoon pumps?\b/i]],
  [/\bserviettes?\b/i, [/\bpaper plates?\b/i, /\bpaper cups?\b/i]],
  [/\b(wool|yarn)\b/i, [/\bcrochet hooks?\b/i, /\bknitting needles?\b/i]],
];
const name = p => String(p.name || p.title || '').trim();
const code = p => String(p.websiteSku || p.sku || p.code || '').trim();
const key = p => code(p).toUpperCase();
function exactHit(query, hits) {
  const q = query.trim().toUpperCase();
  return q && (hits.find(p => key(p) === q) || hits.find(p => String(p.barcode || '').trim().toUpperCase() === q));
}
export function pairingAnchors(query, hits) {
  const exact = exactHit(query, hits);
  return exact ? [exact] : hits.slice(0, 4);
}
// A known finish or brand can help introduce a new item. Use only terms
// present in current visible catalogue titles, never inferred dimensions.
function preferenceScores(catalogue, scores) {
  const tags = p => new Set(name(p).toLowerCase().match(/\b(?:silver|gold|bronze|copper|rose gold|motarro|marlin|dala|pastel|neon)\b/g) || []);
  const interests = new Map();
  if (scores?.size) for (const row of catalogue) {
    const weight = scores.get(key(row));
    if (!weight || row.hidden || row.is_active === false || row.listing_control?.status === 'hidden') continue;
    for (const tag of tags(row)) interests.set(tag, Math.max(weight, interests.get(tag) || 0));
  }
  return p => {
    let bonus = 0;
    for (const tag of tags(p)) bonus = Math.max(bonus, interests.get(tag) || 0);
    return (scores?.get(key(p)) || 0) + Math.min(bonus / 8, 1);
  };
}
export function pairings(query, hits, catalogue, probe = false, scores = null, interests = catalogue, together = null) {
  const q = query.trim();
  if (!q || !hits.length || !catalogue?.length) return [];
  const exact = exactHit(q, hits);
  const group = groups.find(([match]) => match.test(exact ? name(exact) : q) && hits.some(p => match.test(name(p))));
  const barcode = p => String(p.barcode || '').trim().toUpperCase();
  const used = new Set(hits.flatMap(p => [p, ...(p.variants || [])])
    .flatMap(p => [key(p), barcode(p)]).filter(Boolean));
  const picks = [];
  const score = preferenceScores(interests, scores);
  const unused = p => !used.has(key(p)) && !used.has(barcode(p));
  const eligible = catalogue.filter(p => code(p) && name(p) && unused(p)
    && !p.isVariantGroup && !p.hidden && p.is_active !== false && p.listing_control?.status !== 'hidden'
    && p.imageStatus !== 'hidden' && !p.unavailable && !p.colourUnavailable && p.stockUnitConfigured !== false
    && !colourControlFor(p, p.image || p.imageUrl || p.localImage)?.unavailable
    && (probe ? p.stockSource === 'unavailable' && p.stockQty == null && (p.availability?.incomingStatus ?? 'none') === 'none'
      : p.availability?.canOrder !== false && Number(p.stockOnHand ?? p.stockQty ?? p.available_stock) > 0));
  function add(item, related = false) {
    used.add(key(item));
    if (barcode(item)) used.add(barcode(item));
    picks.push(probe ? item : { sku: code(item), title: name(item), image: item.image || item.imageUrl,
      ...(related ? { related:true } : {}) });
  }
  const rank = (a, b) => score(b) - score(a);
  for (const accessory of group?.[1] || []) {
    if (accessory.test(q)) continue;
    const options = eligible.filter(p => unused(p) && accessory.test(name(p)));
    const item = scores?.size ? options.sort(rank)[0] : options[0];
    if (item) add(item);
  }
  if (picks.length) return scores?.size ? picks.sort(rank) : picks;
  const distinct = new Set();
  for (const { row, title } of relatedProducts(exact ? [exact] : hits, eligible, score, together, key)) {
    if (!unused(row) || distinct.has(title)) continue;
    add(row, true);
    distinct.add(title);
    if (picks.length === 3) break;
  }
  return picks;
}
