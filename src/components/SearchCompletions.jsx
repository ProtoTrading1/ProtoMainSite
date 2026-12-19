import { completions } from '../lib/searchCompletions';

export default function SearchCompletions({ query, products, extra, onPick }) {
  const terms = completions(query, products, extra);
  if (!terms.length) return null;
  return (
    <div className="sp-related-search" role="group" aria-label="Suggested searches"
      style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
      {terms.map(term => (
        <button type="button" className="sp-view-all-link" key={term}
          style={{ minHeight: 44, overflowWrap: 'anywhere' }}
          onMouseDown={event => event.preventDefault()} onClick={() => onPick(term)}>
          Search for <strong>{term}</strong>
        </button>
      ))}
    </div>
  );
}
