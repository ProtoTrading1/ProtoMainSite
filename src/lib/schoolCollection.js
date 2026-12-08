import { scrubCachedShowroomProduct } from './catalogueStockFreshness.js';

// Browse candidates only. These groups are not a universal school requirement.
export const SCHOOL_CATEGORIES = [
  ['books', 'Books'], ['files', 'Files'], ['writing', 'Writing'],
  ['measuring', 'Rulers & measuring'], ['erasers', 'Erasers & sharpeners'],
  ['glue', 'Glue & adhesives'], ['accessories', 'Accessories'],
  ['art', 'Art supplies'], ['other', 'Other school-list items'],
];
export const SCHOOL_BOOK_TYPES = [['all', 'All books'], ['exercise', 'Exercise books'], ['college', 'College books'], ['nature', 'Nature study books'], ['counter', 'Counter books'], ['exam', 'Exam pads'], ['other', 'Workbooks & other books']];
export function schoolBookType(product) {
  const title = String(product?.name || product?.title || '').toLowerCase();
  if (/diary|planner/.test(title)) return 'other';
  if (/exam pad/.test(title)) return 'exam';
  if (/nature study/.test(title)) return 'nature';
  if (/college/.test(title)) return 'college';
  if (/counter|quire|hardcover|hard cover/.test(title)) return 'counter';
  if (/exercise/.test(title)) return 'exercise';
  return 'other';
}
export function schoolCategoryForProduct(product) {
  const category = classifySchoolProduct(product);
  return category === 'books' && product?.schoolCollection?.booksEligible === false ? null : category;
}
function isSchoolFilingTitle(title) {
  const words = title.replace(/[^a-z0-9]+/g, ' ');
  if (/\b(?:foot|nail)\s*files?\b|\b(?:cuticle|dividers?|deviders?|fasteners?|christmas|santa|snowman)\b/.test(words)) return false;
  // Filing/display books are document storage, not exercise/workbooks.
  // Mixed or ambiguous book descriptions keep their original book gate.
  if (/\b(?:exercise|college|counter|nature study|exam pads?|note ?books?|manuscript|workbooks?|diary|planner)\b/.test(words)) return false;
  // Recorded filing descriptions may use "looses sleaves"; keep their source text intact.
  return /\b(?:file|filing|unifile) (?:pockets?|sle[ea]ves?)\b|\bloose(?:s|leaf)?(?: leaf)? (?:plastic )?sle[ea]ves?\b|\b(?:display|pocket|flip|filp) (?:files?|books?)\b|\blever ?arch files?\b|\b(?:expanding|suspension) files?\b|\bring binders?\b|\bfolders?\b/.test(words);
}
function classifySchoolProduct(product) {
  if (!product) return null;
  if (product.isVariantGroup) return schoolCategoryForProduct(product.variants?.[0]);
  const policy = product.schoolCollection;
  if (policy?.ready !== true || policy.excluded === true) return null;
  const title = String(product.name || product.title || '').toLowerCase();
  const path = (product.categoryPath || []).join('/').toLowerCase();
  const ordinarySchoolPath = /stationery|school|motarro|mottaro|art/.test(path);
  const filing = isSchoolFilingTitle(title);
  if (policy.category === 'files') return filing ? 'files' : null;
  const filingPlacement = ['books', 'accessories', 'other'].includes(policy.category);
  if ((filingPlacement || (!policy.category && ordinarySchoolPath)) && filing) return 'files';
  if (SCHOOL_CATEGORIES.some(([id]) => id === policy.category)) return policy.category;
  if (!/stationery|school|motarro|mottaro|art/.test(path)) return null;
  if (/hot glue|silicone bars|glue gun|paper cutter|duplicate|carbon book|invoice|cash sale|receipt book|order book|diary|banknote|santa|snowman|christmas|desk.?organi|file divider|slide binder|bath crayon|stretch canvas/.test(title)) return null;
  if (/pencil (bag|case)|scissor|book (bag|cover)|chair bag|book wrap/.test(title)) return 'accessories';
  if (/eraser|sharpener/.test(title) && !/marker/.test(title)) return 'erasers';
  if (/ruler|protractor|compass|math.*set/.test(title)) return 'measuring';
  if (/glue stick|glue clear|adhesive putty|press.?stick|easy stick|pva glue|craft glue/.test(title)) return 'glue';
  if (/exercise|college|counter book|nature study|exam pad|workbook|manuscript|notebook|hardcover|hard cover/.test(title)) return 'books';
  if (/art.supplies\/(paints|sketch|brushes|painting.palettes)/.test(path)) return 'art';
  if (/crayon|oil pastel|paint.?brush|paint brush|water.?colou?r|jumbo marker|colour.*pencil|pencil.*colou?r|tempera|poster paint|acrylic paint|painting palette|sketch|drawing pad/.test(title)) return 'art';
  if (/pencil|fineliner|ball.?point|whiteboard marker|felt.?tip|\bpen\b/.test(title) && !/bag|case|holder/.test(title)) return 'writing';
  if (/slate|black.?board duster|copy paper|bondpaper|adhesive label|name label|drawing paper|colour paper|project board|tissue paper/.test(title)) return 'other';
  return null;
}
export function schoolStockConfirmed(product, now = Date.now()) {
  if (product?.isVariantGroup) return product.variants?.some(row => schoolStockConfirmed(row, now)) || false;
  const current = scrubCachedShowroomProduct(product, now);
  const qty = current?.stockOnHand ?? current?.stockQty;
  return current?.stockSource === 'positill_live' && Number.isSafeInteger(qty) && qty > 0 && current.stockUnitConfigured === true;
}
export function filterSchoolCollection(products, { category = 'all', bookType = 'all', availability = 'available', prioritizeMotarro = false, now = Date.now() } = {}) {
  const filtered = products.filter(product => {
    const group = schoolCategoryForProduct(product);
    if (!group || (category !== 'all' && group !== category)) return false;
    if (category === 'books' && bookType !== 'all' && schoolBookType(product.isVariantGroup ? product.variants?.[0] : product) !== bookType) return false;
    const confirmed = schoolStockConfirmed(product, now);
    return availability === 'needs-checking' ? !confirmed : confirmed;
  });
  if (!prioritizeMotarro) return filtered;
  const isMotarro = product => /motarro|mottaro/i.test(String(product.name || product.title || '') + (product.categoryPath || []).join('/'));
  return filtered.sort((a, b) => Number(isMotarro(b)) - Number(isMotarro(a)));
}
