import { createServer } from 'node:http';
import { CapiClient } from './capi.js';
import { DedupStore } from './dedup.js';

/**
 * Build the relay server. Dependencies injectable for tests.
 * Routes:
 *   POST /event  — {event_name, event_id, user_data:{em,ph,...}, custom_data?}
 *   GET  /health — liveness + dedup stats
 */
export function buildServer({ capi, dedup, log = console.log } = {}) {
  return createServer(async (req, res) => {
    const send = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
    };

    if (req.method === 'GET' && req.url === '/health') {
      return send(200, { ok: true, dedup_entries: dedup.size() });
    }

    if (req.method !== 'POST' || req.url !== '/event') {
      return send(404, { error: 'POST /event or GET /health' });
    }

    let payload;
    try {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return send(400, { error: 'invalid JSON body' });
    }

    const { event_name, event_id } = payload ?? {};
    if (!event_name || !event_id) {
      return send(400, { error: 'event_name and event_id are required' });
    }

    const claim = dedup.claim(event_name, event_id);
    if (claim !== 'fresh') {
      log(`[relay] DEDUP ${event_name}/${event_id} (${claim}) — not forwarded`);
      return send(200, { status: 'deduplicated', reason: claim, event_id });
    }

    try {
      const meta = await capi.send(payload);
      dedup.commit(event_name, event_id);
      log(`[relay] SENT  ${event_name}/${event_id} → events_received=${meta.events_received} fbtrace=${meta.fbtrace_id}`);
      return send(200, { status: 'sent', event_id, meta });
    } catch (err) {
      dedup.release(event_name, event_id); // retry stays possible
      log(`[relay] FAIL  ${event_name}/${event_id}: ${err.message}`);
      return send(err.fatal ? 400 : 502, { status: 'error', error: err.message, event_id });
    }
  });
}

// --- entrypoint (skipped when imported by tests) ---
const { pathToFileURL } = await import('node:url');
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { loadEnv } = await import('./env.js');
  const env = loadEnv();
  const capi = new CapiClient({
    datasetId: env.DATASET_ID,
    accessToken: env.CAPI_ACCESS_TOKEN,
    apiVersion: env.GRAPH_API_VERSION,
    testEventCode: env.TEST_EVENT_CODE || null,
  });
  const dedup = new DedupStore({
    windowMs: Number(env.DEDUP_WINDOW_HOURS || 24) * 3600_000,
    file: new URL('../.dedup.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
  });
  const port = Number(env.PORT || 8037);
  buildServer({ capi, dedup }).listen(port, () => {
    console.log(`[capi-relay] listening on :${port} → dataset ${env.DATASET_ID} (${env.GRAPH_API_VERSION || 'v25.0'})${env.TEST_EVENT_CODE ? ` test_event_code=${env.TEST_EVENT_CODE}` : ''}`);
  });
}
