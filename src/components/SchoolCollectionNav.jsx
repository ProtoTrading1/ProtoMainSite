import { SCHOOL_CATEGORIES, SCHOOL_BOOK_TYPES } from '../lib/schoolCollection';
import './SchoolCollectionNav.css';

export default function SchoolCollectionNav({ refinements, onFilter, onReset }) {
  const category = refinements.schoolCategory || 'all';
  const availability = refinements.schoolAvailability || 'available';
  const bookType = refinements.schoolBookType || 'all';
  return (
    <section className="school-collection" aria-label="Back to School collection">
      <div className="school-intro">
        <strong>Back to School</strong>
        <p>Browse existing wholesale products, then compare the exact description and pack quantity with your school’s list. Requirements vary by school and grade; alternatives need school approval.</p>
      </div>
      <nav className="school-categories" aria-label="School supply categories">
        {[['all', 'All school supplies'], ...SCHOOL_CATEGORIES].map(([id, label]) => (
          <button key={id} type="button" aria-pressed={category === id} onClick={() => onFilter('schoolCategory', id)}>{label}</button>
        ))}
      </nav>
      {category === 'books' && (
        <nav className="school-categories" aria-label="Book types">
          {SCHOOL_BOOK_TYPES.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={bookType === id} onClick={() => onFilter('schoolBookType', id)}>{label}</button>
          ))}
        </nav>
      )}
      <div className="school-stock-controls">
        <label>
          Availability
          <select value={availability} onChange={event => onFilter('schoolAvailability', event.target.value)}>
            <option value="available">Confirmed available stock</option>
            <option value="needs-checking">Incoming, unavailable or unverified</option>
          </select>
        </label>
        <button type="button" onClick={onReset}>Reset school filters</button>
      </div>
      <p className="school-stock-note">
        {availability === 'available'
          ? 'Only current, confirmed stock with a configured selling unit is shown. Quantities are wholesale packs or units as listed.'
          : 'These items are not confirmed available now. Check the product’s status and live stock before choosing an alternative.'}
      </p>
    </section>
  );
}
