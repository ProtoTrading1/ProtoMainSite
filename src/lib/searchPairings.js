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
export function pairings(query, hits, catalogue, probe = false) {
  const q = query.trim();
  if (!q || !hits.length || !catalogue?.length) return [];
  const exact = hits.find(p => [key(p), String(p.barcode || '').toUpperCase()].includes(q.toUpperCase()));
  const group = groups.find(([match]) => match.test(exact ? name(exact) : q) && hits.some(p => match.test(name(p))));
  if (!group) return [];
  const used = new Set(hits.flatMap(p => [key(p), String(p.barcode || '').toUpperCase()]).filter(Boolean));
  const picks = [];
  for (const accessory of group[1]) {
    const item = catalogue.find(p => code(p) && !used.has(key(p)) && !used.has(String(p.barcode || '').toUpperCase())
      && !p.isVariantGroup && !p.hidden && p.is_active !== false && p.listing_control?.status !== 'hidden'
      && p.stockUnitConfigured !== false
      && (probe ? p.stockSource === 'unavailable' && p.stockQty == null && (p.availability?.incomingStatus ?? 'none') === 'none'
        : p.availability?.canOrder !== false && Number(p.stockOnHand ?? p.stockQty ?? p.available_stock) > 0)
      && accessory.test(name(p)) && !accessory.test(q));
    if (item) {
      used.add(key(item));
      if (item.barcode) used.add(String(item.barcode).toUpperCase());
      picks.push(probe ? item : { sku: code(item), title: name(item), image: item.image || item.imageUrl });
    }
  }
  return picks;
}
