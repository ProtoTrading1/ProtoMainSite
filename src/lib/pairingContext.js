import { createContext } from 'react';
import { supabase } from './supabase';
import { createProfile } from './pairingProfile';

export const PairingContext = createContext(null);

export function accountPairings(account) {
  let storage;
  try { storage = window.localStorage; } catch { /* unavailable */ }
  return createProfile(account, storage, async id => {
    const controller = new AbortController();
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Recommendation history timed out'));
        controller.abort();
      }, 3000);
    });
    try {
      const request = supabase.from('orders')
        .select('customer_id,status,items')
        .eq('customer_id', id)
        .in('status', ['completed', 'payment received', 'Completed', 'Payment Received', 'COMPLETED', 'PAYMENT RECEIVED'])
        .order('created_at', { ascending: false }).limit(10).abortSignal(controller.signal);
      const { data, error } = await Promise.race([request, deadline]);
      if (error) throw error;
      return data;
    } finally {
      clearTimeout(timer);
    }
  });
}
