import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildServer } from '../src/server.js';
import { CapiClient } from '../src/capi.js';
import { DedupStore } from '../src/dedup.js';

function makeRig({ transport }) {
  const capi = new CapiClient({ datasetId: 'DS', accessToken: 'TOKEN', transport, maxRetries: 0 });
  const dedup = new DedupStore();
  const server = buildServer({ capi, dedup, log: () => {} });
  return new Promise((resolve) => {
    server.listen(0, () => {
      const { port } = server.address();
      resolve({
        post: (body) =>
          fetch(`http://127.0.0.1:${port}/event`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }).then(async (r) => ({ code: r.status, json: await r.json() })),
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

const okTransport = (calls) => async (url, opts) => {
  calls.push(JSON.parse(opts.body));
  return { ok: true, status: 200, json: async () => ({ events_received: 1, fbtrace_id: 'TRACE' }) };
};

test('two POSTs with the same event_id → exactly one upstream call', async () => {
  const calls = [];
  const rig = await makeRig({ transport: okTransport(calls) });
  const evt = { event_name: 'Lead', event_id: 'lead-42', user_data: { em: 'a@b.c' } };
  const first = await rig.post(evt);
  const second = await rig.post(evt);
  await rig.close();

  assert.equal(first.json.status, 'sent');
  assert.equal(second.json.status, 'deduplicated');
  assert.equal(calls.length, 1, 'Meta must receive the event exactly once');
});

test('PII is hashed before leaving the relay', async () => {
  const calls = [];
  const rig = await makeRig({ transport: okTransport(calls) });
  await rig.post({ event_name: 'Lead', event_id: 'x1', user_data: { em: 'user@example.com' } });
  await rig.close();

  const sent = calls[0].data[0].user_data.em;
  assert.match(sent, /^[0-9a-f]{64}$/, 'email must be a sha256 hex, not plaintext');
  assert.notEqual(sent, 'user@example.com');
});

test('upstream 5xx → key released, retry goes through', async () => {
  let attempt = 0;
  const transport = async () => {
    attempt++;
    if (attempt === 1) return { ok: false, status: 503, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ events_received: 1, fbtrace_id: 'T' }) };
  };
  const rig = await makeRig({ transport });
  const evt = { event_name: 'Purchase', event_id: 'p-1', user_data: {} };
  const first = await rig.post(evt);
  const second = await rig.post(evt);
  await rig.close();

  assert.equal(first.code, 502);
  assert.equal(second.json.status, 'sent', 'retry after failure must be allowed');
});

test('missing event_id is rejected', async () => {
  const rig = await makeRig({ transport: okTransport([]) });
  const res = await rig.post({ event_name: 'Lead', user_data: {} });
  await rig.close();
  assert.equal(res.code, 400);
});
