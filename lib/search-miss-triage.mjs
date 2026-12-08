// Read-only triage. A zero-result event alone never proves a search defect.
const clean = value => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
const canonical = value => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;

export function collapseSearchMisses(events, { since } = {}) {
  const cutoff = Date.parse(since);
  if (!Number.isFinite(cutoff)) throw new Error('An explicit release/evidence cutoff is required');
  const groups = new Map();
  for (const event of events) {
    const at = Date.parse(event.created_at);
    if (!Number.isFinite(at) || at < cutoff || event.results_found !== 0) continue;
    const query = clean(event.search_term || event.normalized_search_term);
    if (!query) continue;
    // Do not merge different channels, filters or application versions.
    // Old events lacking these fields remain explicitly unscoped evidence.
    const scope = { collection: event.collection || 'unknown', filters: event.filters ?? null, version: event.application_version || 'unknown' };
    const key = JSON.stringify([query, canonical(scope)]);
    let row = groups.get(key);
    if (!row) groups.set(key, row = { query, ...scope, attempts: 0, firstAt: event.created_at, lastAt: event.created_at, needsTrackingReview: false });
    row.attempts++;
    if (at < Date.parse(row.firstAt)) row.firstAt = event.created_at;
    if (at > Date.parse(row.lastAt)) row.lastAt = event.created_at;
    // A later cart addition can be a separate journey; flag, never infer cause.
    row.needsTrackingReview ||= event.added_to_cart === true || event.order_created === true;
  }
  return [...groups.values()].sort((a, b) => b.attempts - a.attempts || a.query.localeCompare(b.query));
}

export function classifySearchMiss(observation = {}) {
  if (observation.lookupFailed === true) return 'request_or_retry_failure';
  if (observation.replayComplete !== true) return 'unverified_replay';
  if (observation.queryVisible === true) return 'not_reproduced';
  if (observation.exactVisible !== true && observation.unfilteredExactVisible === true) return 'collection_or_filter';
  if (observation.sourceExists === false) return 'missing_source_product';
  if (observation.eligible === false) return 'visibility_or_availability_hold';
  if (observation.sourceExists === true && observation.eligible === true
    && (observation.indexContainsExact === false || observation.indexMatchesSource === false)) return 'stale_index_or_sync';
  if (observation.exactVisible === true && observation.sameCollectionAndFilters === true) return 'wording_or_normalization';
  return 'unverified_cause';
}
