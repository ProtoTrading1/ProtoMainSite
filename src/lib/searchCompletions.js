import { correctedSearchWords } from '../../lib/search-normalization.mjs';

export function completions(query, products = [], extra = []) {
  const raw = String(query || '').trim();
  if (!/^[a-z]+(?: +[a-z]+)*$/i.test(raw) || raw.length > 60) return [];
  const corrected = correctedSearchWords(raw).toLowerCase();
  const terms = corrected.split(/ +/);
  const tail = terms.pop();
  if (tail.length < 3) return [];
  const options = new Set();
  for (const group of [products, extra]) {
    for (const product of group || []) {
      const words = String(product.name || product.title || '').toLowerCase().match(/[a-z0-9]+/g) || [];
      if (!terms.every(term => words.includes(term))) continue;
      for (const word of words) {
        if (!/^[a-z]+$/.test(word) || !word.startsWith(tail)) continue;
        const term = [...terms, word].join(' ');
        if (term !== raw.toLowerCase() && term.length <= 60) options.add(term);
        if (options.size === 3) return [...options];
      }
    }
  }
  return [...options];
}
