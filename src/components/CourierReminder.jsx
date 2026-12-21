import { useEffect, useState } from 'react';
import { Bell, CircleCheck, Truck } from 'lucide-react';
import { authHeaders, refreshAuthHeaders, captureAuthIdentity, assertAuthIdentity } from '../lib/authHeaders';
import './CourierReminder.css';

async function reminder(customerId, method, signal) {
  const identity = captureAuthIdentity();
  const request = async headers => {
    assertAuthIdentity(identity);
    if (identity.userId !== customerId) throw new Error('Account changed');
    return fetch('/api/courier-reminder', { method, headers, signal, cache: 'no-store' });
  };
  let response = await request(await authHeaders());
  if (response.status === 401) response = await request(await refreshAuthHeaders());
  const data = await response.json();
  assertAuthIdentity(identity);
  if (!response.ok || (data.open !== false && (data.open !== true || typeof data.requested !== 'boolean'))) {
    throw new Error('Reminder unavailable');
  }
  return data;
}

export default function CourierReminder({ customerId }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    let mounted = true;
    reminder(customerId, 'GET', controller.signal)
      .then(data => { if (mounted) setStatus(data); })
      .catch(() => { if (mounted) setError(true); })
      .finally(() => clearTimeout(timer));
    return () => { mounted = false; controller.abort(); clearTimeout(timer); };
  }, [customerId, attempt]);

  if (!status) return error ? (
    <button type="button" className="courier-retry" onClick={() => { setError(false); setAttempt(n => n + 1); }}>
      Delivery reminder unavailable. Retry
    </button>
  ) : null;
  if (!status.open) return null;
  const saved = status.requested;
  const Icon = saved ? CircleCheck : Truck;
  async function change() {
    if (busy) return;
    setBusy(true);
    setError(false);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      setStatus(await reminder(customerId, saved ? 'DELETE' : 'PUT', controller.signal));
    } catch {
      setError(true);
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }

  return (
    <div className={saved ? 'courier-note is-saved' : 'courier-note'}>
      <div aria-live="polite" aria-atomic="true">
        <strong><Icon size={19} aria-hidden="true" />{saved ? 'Your reminder is set' : 'Courier collections are paused'}</strong>
        <p>{saved ? 'We’ll email you once when deliveries resume. You can keep editing your basket.' :
          'Keep adding to your basket while couriers are closed. We can send one email to your account address when deliveries resume.'}</p>
      </div>
      <button type="button" disabled={busy} onClick={change}>
        {!saved && <Bell size={17} aria-hidden="true" />}
        {busy ? 'Saving…' : saved ? 'Cancel reminder' : 'Notify me when deliveries resume'}
      </button>
      {error && <p role="alert">We couldn’t confirm the change. Please try again.</p>}
      <small>Saving your basket doesn’t reserve stock or lock in prices.</small>
    </div>
  );
}
