import { Loader2, RefreshCw } from 'lucide-react';
import './ShowroomStockReadout.css';

export default function ShowroomStockReadout({ product, onRetry }) {
  const observation = product.showroomStockObservation;
  const checking = observation?.status === 'checking';
  const verified = observation?.status === 'verified';
  const failed = observation?.status === 'unavailable';
  const tone = verified ? (Number(observation.qty) > 0 ? 'available' : 'zero') : checking ? 'checking' : failed ? 'unavailable' : 'unchecked';

  return (
    <div className={`stock-check showroom-stock showroom-stock--${tone}`}>
      <span className="stock-result showroom-stock__result" role="status" aria-live="polite" aria-atomic="true">
        {checking ? <><Loader2 size={14} className="stock-spin" aria-hidden="true" />Checking live stock…</>
          : verified ? <><span>Live stock:</span> <strong>{observation.qty}</strong></>
            : failed ? 'Live check failed' : 'Not checked yet'}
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
