import fs from 'node:fs';
import { collapseSearchMisses, classifySearchMiss } from '../lib/search-miss-triage.mjs';

// Offline report only: no credentials, network, catalogue writes or deployment.
const [file, since] = process.argv.slice(2);
if (!file || !since) throw new Error('Usage: node scripts/triage-search-misses.mjs evidence.json ISO_RELEASE_CUTOFF');
const evidence = JSON.parse(fs.readFileSync(file, 'utf8'));
console.log(JSON.stringify({
  since,
  misses: collapseSearchMisses(evidence.events || [], { since }),
  cases: (evidence.cases || []).map(row => ({ ...row, cause: classifySearchMiss(row.observation) })),
}, null, 2));
