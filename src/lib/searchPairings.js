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
export function pairings(query, hits, catalogue, probe = false, scores = null, interests = catalogue) {
  const q = query.trim();
  if (!q || !hits.length || !catalogue?.length) return [];
  const exact = hits.find(p => [key(p), String(p.barcode || '').toUpperCase()].includes(q.toUpperCase()));
  const group = groups.find(([match]) => match.test(exact ? name(exact) : q) && hits.some(p => match.test(name(p))));
  if (!group) return [];
  const used = new Set(hits.flatMap(p => [key(p), String(p.barcode || '').toUpperCase()]).filter(Boolean));
  const picks = [];
  const score = preferenceScores(interests, scores);
  // Rank only within the approved complements. Never expand the set of
  // eligible items, change the search hits, or mutate the catalogue.
  const rank = (a, b) => score(b) - score(a);
  for (const accessory of group[1]) {
    const eligible = catalogue.filter(p => code(p) && !used.has(key(p)) && !used.has(String(p.barcode || '').toUpperCase())
      && !p.isVariantGroup && !p.hidden && p.is_active !== false && p.listing_control?.status !== 'hidden'
      && p.stockUnitConfigured !== false
      && (probe ? p.stockSource === 'unavailable' && p.stockQty == null && (p.availability?.incomingStatus ?? 'none') === 'none'
        : p.availability?.canOrder !== false && Number(p.stockOnHand ?? p.stockQty ?? p.available_stock) > 0)
      && accessory.test(name(p)) && !accessory.test(q));
    const item = scores?.size ? eligible.sort(rank)[0] : eligible[0];
    if (item) {
      used.add(key(item));
      if (item.barcode) used.add(String(item.barcode).toUpperCase());
      picks.push(probe ? item : { sku: code(item), title: name(item), image: item.image || item.imageUrl });
    }
  }
  return scores?.size ? picks.sort(rank) : picks;
}

