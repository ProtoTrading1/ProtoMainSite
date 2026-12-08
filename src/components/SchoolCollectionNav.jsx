import { SCHOOL_CATEGORIES, SCHOOL_BOOK_TYPES } from '../lib/schoolCollection';
import './SchoolCollectionNav.css';

export default function SchoolCollectionNav({ refinements, onFilter, onReset }) {
  const category = refinements.schoolCategory || 'all';
  const availability = refinements.schoolAvailability || 'available';
  const bookType = refinements.schoolBookType || 'all';
  return (
    <section className="school-collection" aria-label="Back to School collection">
      <p className="school-intro">Choose a product type, then compare sizes, pages and selling units with your school’s list.</p>
      <div className="school-filter-heading"><span>Product type</span><span className="school-nav-hint">Scroll for more types</span></div>
      <nav className="school-categories" aria-label="School supply categories">
        {[['all', 'All school supplies'], ...SCHOOL_CATEGORIES].map(([id, label]) => (
          <button key={id} type="button" aria-pressed={category === id} onClick={() => onFilter('schoolCategory', id)}>{label}</button>
        ))}
      </nav>
      {category === 'books' && (
        <>
          <div className="school-filter-heading"><span>Book type</span></div>
          <nav className="school-categories school-book-types" aria-label="Book types">
            {SCHOOL_BOOK_TYPES.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={bookType === id} onClick={() => onFilter('schoolBookType', id)}>{label}</button>
            ))}
          </nav>
        </>
      )}
      <div className="school-stock-controls">
        <label htmlFor="school-stock-view">Availability</label>
        <select id="school-stock-view" value={availability} onChange={event => onFilter('schoolAvailability', event.target.value)}>
          <option value="available">Confirmed available stock</option>
          <option value="needs-checking">Unavailable / needs checking</option>
        </select>
        <button type="button" onClick={onReset}>Reset school filters</button>
      </div>
      <p className="school-stock-note">
        {availability === 'available'
          ? 'Current stock in the listed wholesale units. Requirements vary by school; check alternatives with your school.'
          : 'Items may be out of stock, incoming or unverified. Read each item’s status before ordering.'}
      </p>
    </section>
  );
}
