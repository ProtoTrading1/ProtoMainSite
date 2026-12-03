// Verified 60g Motarro air-clay colours. Each option keeps its own sellable code.
export const CLAY_COLOURS = Object.freeze([
  ['ME035-7', 'Pink'],
  ['ME035-2', 'Black'],
  ['ME035-5', 'Dark pink'],
  ['ME035-6', 'Light pink'],
  ['ME035-10', 'Yellow'],
  ['ME035-12', 'Purple'],
  ['ME035-16', 'Dark blue'],
  ['ME035-17', 'Brown'],
  ['ME035-18', 'Charcoal black'],
  ['ME035-19', 'Green'],
  ['ME035-20', 'Light green'],
  ['ME035-22', 'Mint green'],
  ['ME035-24', 'Orange'],
].map(member => Object.freeze(member)));

export function withClayGroup(existing) {
  if (CLAY_COLOURS.some(([sku]) => existing?.has(sku))) return existing;
  const result = new Map(existing || []);
  for (const [sku, variantLabel] of CLAY_COLOURS) {
    result.set(sku, {
      groupId: 'motarro-air-clay-60g',
      groupPrimarySku: 'ME035-7',
      groupTitle: 'MOTARRO AIR CLAY | 60g',
      variantLabel,
    });
  }
  return result;
}
