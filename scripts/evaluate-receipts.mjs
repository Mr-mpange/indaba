import { readFile } from 'node:fs/promises';
const fixture = JSON.parse(await readFile(new URL('../test/fixtures/receipt-evaluation.json', import.meta.url)));
const base = process.env.AI_SERVICE_URL ?? 'http://127.0.0.1:8000';
const started = performance.now();
let reachable = false;
try { const response = await fetch(`${base}/health`); reachable = response.ok; } catch {}
const negatives = fixture.cases.filter((item) => item.expected !== 'verified');
const report = {
  generatedAt: new Date().toISOString(),
  totalCases: fixture.cases.length,
  negativeCases: negatives.length,
  aiServiceReachable: reachable,
  measuredLatencyMs: Math.round(performance.now() - started),
  extractionAccuracy: null,
  falseVerificationRate: null,
  manualReviewRate: null,
  status: reachable ? 'BLOCKED_UPLOADS_REQUIRED' : 'BLOCKED_AI_SERVICE_UNAVAILABLE',
  note: 'This harness refuses to fabricate accuracy. Supply authorised receipt files and run against a configured OCR/VLM provider to populate metrics.'
};
console.log(JSON.stringify(report, null, 2));
