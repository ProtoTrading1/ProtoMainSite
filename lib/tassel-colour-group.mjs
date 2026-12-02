// Scoped colour family: each member retains its own Positill code and stock.
// Do not enable site-wide grouping or merge the stock balances.
export const TASSEL_COLOURS = Object.freeze([
  ['8613802523', 'Multi-coloured'],
  ['8613802501', 'Red'],
  ['8613802520', 'Bright orange'],
  ['8613802517', 'Black'],
  ['8613802516', 'White'],
  ['8613802522', 'Grey'],
  ['8613802521', 'Dark blue'],
  ['8613802509', 'Light blue'],
  ['8613802506', 'Green'],
  ['8613802503', 'Dark green'],
  ['8613800025', 'Light green'],
].map(member => Object.freeze(member)));

export function withTasselGroup(existing) {
  // A normal Admin group takes precedence over this scoped presentation.
  if (TASSEL_COLOURS.some(([sku]) => existing?.has(sku))) return existing;
  const result = new Map(existing || []);
  for (const [sku, variantLabel] of TASSEL_COLOURS) {
    result.set(sku, {
      groupId: 'tassels-8cm-pack10',
      groupPrimarySku: '8613802523',
      groupTitle: 'TASSEL | 8cm | ±10PCS',
      variantLabel,
    });
  }
  return result;
}
