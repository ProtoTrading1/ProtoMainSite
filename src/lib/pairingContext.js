import { createContext } from 'react';
import { supabase } from './supabase';
import { createProfile } from './pairingProfile';

export const PairingContext = createContext(null);

export function accountPairings(account) {
  let storage;
  try { storage = window.localStorage; } catch { /* unavailable */ }
  return createProfile(account, storage, async id => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const { data, error } = await supabase.from('orders')
        .select('customer_id,status,items')
        .eq('customer_id', id)
        .in('status', ['completed', 'payment received', 'Completed', 'Payment Received', 'COMPLETED', 'PAYMENT RECEIVED'])
        .order('created_at', { ascending: false }).limit(10).abortSignal(controller.signal);
      return error ? [] : data;
    } finally {
      clearTimeout(timer);
    }
  });
}
