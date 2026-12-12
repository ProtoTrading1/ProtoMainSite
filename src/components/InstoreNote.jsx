import { MAX_ITEM_PREFERENCE_LENGTH } from '../../lib/item-preference.mjs';

export default function InstoreNote({ value, onChange, excess = 0 }) {
  return <label className="instore-preference instore-preference--in-card">
    Preferred colour/design or notes <small>(required)</small>
    <textarea required value={value} onChange={event => onChange(event.target.value)}
      maxLength={MAX_ITEM_PREFERENCE_LENGTH} rows={2} aria-invalid={excess > 0 || undefined}
      placeholder="e.g. Dark blue or Any colour" />
    {excess > 0
      ? <span role="alert">Shorten your note by {excess} characters to include your selection.</span>
      : <span>Enter a note to add this item. Type “Any colour” if you have no preference.</span>}
  </label>;
}
