# CAPI Relay — server-side Meta Conversions API with event_id dedup

A small, zero-dependency Node service that turns backend events (webhooks, CRM
hooks, payment callbacks) into **Meta Conversions API** events — with the two
things naive CAPI integrations get wrong:

1. **PII never leaves the server un-hashed.** Email, phone, name, city, zip are
   normalized exactly to Meta's spec (lowercase/trim email, digits-only phone,
   etc.) and SHA-256 hashed before the payload is built. Technical fields
   (`client_ip_address`, `client_user_agent`, `fbp`, `fbc`) pass through as
   Meta requires. Unknown fields are **dropped**, so stray PII can't leak.
2. **Retries never double-fire.** Every event carries an `event_id`. The relay
   keeps a TTL dedup window keyed on `(event_name, event_id)` — the same pair
   Meta itself dedups on — persisted to disk, so webhook retries, queue
   redeliveries, and even a relay restart can't inflate your conversions.
   A failed upstream POST *releases* the key, so legitimate retries still work.

```
webhook / CRM / checkout                    Meta Events Manager
        │  POST /event                              ▲
        ▼                                           │
┌────────────────────────────────────────────┐     │
│  capi-relay                                │     │
│  1. validate (event_name + event_id)      │     │
│  2. dedup claim  ──► duplicate? → 200 stop │     │
│  3. hash PII (SHA-256, Meta normalization) │     │
│  4. POST graph.facebook.com/v25.0/         │─────┘
│     {DATASET_ID}/events  (+ retries 5xx)   │
│  5. commit dedup key only on success       │
└────────────────────────────────────────────┘
```

## Run

```bash
cp .env.example .env   # fill DATASET_ID, CAPI_ACCESS_TOKEN, TEST_EVENT_CODE
npm start              # relay on :8037
npm run demo           # fires the same Lead twice → Meta receives it once
npm test               # 12 offline tests (hashing vectors, dedup, integration)
```

`npm run demo` simulates a webhook retry: two POSTs, same `event_id`.
Expected output: `#1 sent (events_received=1)`, `#2 deduplicated` — and in
**Events Manager → Test Events** exactly one `Lead` shows up, `server`-sourced.

### Verified live (2026-07-14)

Ran against a real Meta dataset (`1346639843545785`, Graph API v25.0, System-User
token). `npm run demo` fired the same `Lead` twice:

```
POST #1 → sent          (Meta events_received=1, fbtrace AqmXMxOS2sKOCIebBVNWMOY)
POST #2 → deduplicated  (same event_id — relay dropped it, never reached Meta)
```

Events Manager → Test Events showed **exactly one** server-sourced `Lead`
(`event_id lead-demo-live-001`, value 49 USD, hashed Email/IP/Phone/UA). Proof:
`capi-test-events.png` (Meta UI) + `capi-dedup-terminal.png` (relay output).

## API

`POST /event`

```json
{
  "event_name": "Lead",
  "event_id": "lead-8412",              // your idempotency key (required)
  "action_source": "website",
  "event_source_url": "https://site/pricing",
  "user_data": {
    "em": "jane@example.com",           // hashed by the relay
    "ph": "+1 303 555 0142",            // hashed by the relay
    "client_ip_address": "203.0.113.7", // passed through
    "client_user_agent": "Mozilla/5.0"
  },
  "custom_data": { "value": 49.0, "currency": "USD" }
}
```

Responses: `{"status":"sent"}` · `{"status":"deduplicated"}` ·
`{"status":"error"}` (502 = retry later, key released; 400 = payload bug).

`GET /health` → `{"ok":true,"dedup_entries":N}`

## Swap in your dataset

Everything lives in `.env`: `DATASET_ID` (Events Manager dataset/pixel id),
`CAPI_ACCESS_TOKEN` (Events Manager → Settings → Conversions API → Generate
access token), `TEST_EVENT_CODE` (Test Events tab; **remove in production** —
events then flow into the real dataset), `GRAPH_API_VERSION`,
`DEDUP_WINDOW_HOURS`.

## Browser-pixel dedup

If the same conversion is also fired by the browser pixel, give both sides the
same `event_id` + `event_name` — Meta will keep exactly one. This relay's
window protects the *server* leg; the pixel leg dedups against it for free.

## Notes

- Node ≥18, no npm dependencies (uses built-in `http`, `crypto`, `fetch`).
- Dedup store: in-memory Map + `.dedup.json` persistence. For multi-instance
  deployments swap `DedupStore` for Redis `SET NX PX` — same interface, ~20
  lines.
- GA4 leg: the same event can be forwarded to GA4 Measurement Protocol; kept
  out of this repo to keep the proof focused.
