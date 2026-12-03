import { Loader2, RefreshCw } from 'lucide-react';
import './ShowroomStockReadout.css';

export default function ShowroomStockReadout({ product, onRetry }) {
  const observation = product.showroomStockObservation;
  const checking = observation?.status === 'checking';
  const verified = observation?.status === 'verified';
  const tone = verified ? (Number(observation.qty) > 0 ? 'available' : 'zero') : checking ? 'checking' : 'unavailable';

  return (
    <div className={`stock-check showroom-stock showroom-stock--${tone}`}>
      <span className="stock-result showroom-stock__result" role="status" aria-live="polite" aria-atomic="true">
        {checking ? <><Loader2 size={14} className="stock-spin" aria-hidden="true" />Checking live stock…</>
          : verified ? <><span>Live stock:</span> <strong>{observation.qty}</strong></>
            : 'Stock unavailable'}
      </span>
      {!checking && (
        <button type="button" className="showroom-stock__refresh" onClick={onRetry}>
          <RefreshCw size={14} aria-hidden="true" />
          Check live stock
        </button>
      )}
    </div>
  );
}
