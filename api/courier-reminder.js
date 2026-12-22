import { createClient } from '@supabase/supabase-js';
import { requireApprovedCustomer } from './_auth.js';

const closure = 'december-2026';

export async function courierReminder(req, res, authorize, service, open) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!['GET', 'PUT', 'DELETE'].includes(req.method)) return res.status(405).end();
  const account = await authorize(req, res);
  if (!account) return;
  if (!open && req.method !== 'DELETE') return res.status(200).json({ open: false });
  const key = { customer_id: account.customer.id, closure_key: closure };
  const table = service().from('courier_resume_requests');
  let result;
  if (req.method === 'GET') {
    result = await table.select('requested_at').match(key).maybeSingle();
  } else if (req.method === 'PUT') {
    result = await table.upsert(key, { onConflict: 'customer_id,closure_key', ignoreDuplicates: true });
  } else {
    result = await table.delete().match(key);
  }
  if (result.error) return res.status(503).json({ error: 'Reminder temporarily unavailable' });
  return res.status(200).json({ open, requested: req.method === 'GET' ? !!result.data : req.method === 'PUT' });
}

export default function handler(req, res) {
  // Closing registration never initiates email delivery.
  return courierReminder(req, res, requireApprovedCustomer, () => createClient(
    process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } },
  ), process.env.COURIER_COLLECTIONS_RESUMED !== 'true');
}
