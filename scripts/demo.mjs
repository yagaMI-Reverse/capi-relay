/**
 * Live demo: fires the SAME Lead event twice at the local relay.
 * Expected: first → sent (Meta events_received=1), second → deduplicated.
 * Watch it arrive exactly once in Events Manager → Test Events.
 *
 * Usage: npm start (in another terminal) → npm run demo
 */
const RELAY = process.env.RELAY_URL || 'http://127.0.0.1:8037';
const eventId = `lead-${process.env.EVENT_SEED || Date.now()}`;

const event = {
  event_name: 'Lead',
  event_id: eventId,
  action_source: 'website',
  event_source_url: 'https://example-landing.test/pricing',
  user_data: {
    em: 'jane.doe@example.com',
    ph: '+1 303 555 0142',
    client_ip_address: '203.0.113.7',
    client_user_agent: 'Mozilla/5.0 (demo)',
  },
  custom_data: { lead_source: 'webinar-form', value: 49.0, currency: 'USD' },
};

const post = async (label) => {
  const res = await fetch(`${RELAY}/event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event),
  });
  const json = await res.json();
  console.log(`\n${label} → HTTP ${res.status}`);
  console.log(JSON.stringify(json, null, 2));
  return json;
};

console.log(`Relay: ${RELAY}   event_id: ${eventId}`);
console.log('Simulating a webhook retry: same event delivered twice…');

const a = await post('POST #1 (original delivery)');
const b = await post('POST #2 (webhook retry, same event_id)');

console.log('\n--- RESULT ---');
console.log(`#1: ${a.status}${a.meta ? ` (Meta events_received=${a.meta.events_received})` : ''}`);
console.log(`#2: ${b.status}${b.reason ? ` (${b.reason})` : ''}`);
if (a.status === 'sent' && b.status === 'deduplicated') {
  console.log('✅ Retry did NOT double-fire — check Test Events: exactly one Lead.');
} else {
  console.log('⚠️ Unexpected outcome — see relay logs.');
}
