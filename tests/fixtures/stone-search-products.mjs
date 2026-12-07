// Exact codes/descriptions from the read-only active Instore index, 7 Dec 2026.
// Prices, stock and images are disposable local test values, not live promises.
const identities = [
  ['8613000179', 'S/PRECIOUS CHIPS AMETHYST 5*8mm'],
  ['8613001105', 'S/PRECIOUS AMETHYST 8*10mm'],
  ['8613100038', 'SYNTHETIC BEADS 16mm'],
  ['8613100165', 'HOWLITE STARFISH 15mm'],
  ['8613100181', 'SYNTHETIC  4MM'],
  ['8613000166', 'S/PRECIOUS CHIPS BLUE TURQ 5*8mm'],
];
export const stoneProducts = identities.map(([sku, name]) => ({
  id: sku, sku, code: sku, name, title: name, description: name, originalDescription: name,
  category: 'Instore Products', price: 49.5, stockQty: 30, stockOnHand: 30,
  minQty: 1, image: '/bag_black.png', isExtendedRange: true,
  availability: { state: 'in_stock', canOrder: true, label: 'In stock' },
}));
