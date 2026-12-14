import { useId } from 'react';
import { Check, PencilLine } from 'lucide-react';
import { MAX_ITEM_PREFERENCE_LENGTH } from '../../lib/item-preference.mjs';
import { instoreNoteState } from '../lib/instoreNote';

export default function InstoreNote({ value, onChange, required, excess = 0, inputRef }) {
  const id = useId();
  const ready = !excess && Boolean(instoreNoteState(value).preference);
  const label = ready ? 'Note entered' : excess ? 'Shorten your note' : required ? 'Note required to add this item' : 'Notes (optional)';
  const Icon = ready ? Check : PencilLine;
  return (
    <div className="instore-preference instore-preference--in-card" data-ready={ready} data-required={required}>
      <label htmlFor={id}>
        <Icon size={16} aria-hidden="true" />
        <strong aria-live="polite" aria-atomic="true">{label}</strong>
      </label>
      <span id={id + '-hint'}>
        {required ? <>Tell us your preferred colour or design. No preference? Type <strong>“Any colour”</strong>.</> : 'Add a colour, design or packing request if needed.'}
      </span>
      <textarea id={id} ref={inputRef} required={required} value={value} onChange={event => onChange(event.target.value)}
        maxLength={MAX_ITEM_PREFERENCE_LENGTH} rows={2} aria-invalid={excess > 0 || undefined}
        aria-label="Preferred colour/design or notes"
        aria-describedby={id + '-hint' + (excess ? ' ' + id + '-error' : '')}
        placeholder="e.g. Dark blue" />
      {excess > 0 && <span id={id + '-error'} role="alert">Remove {excess} {excess === 1 ? 'character' : 'characters'} to include your selection.</span>}
    </div>
  );
}
