import { hashUserData } from './hash.js';

/**
 * Meta Conversions API client. Builds the /events payload and POSTs it.
 * `transport` is injectable so tests run fully offline.
 */
export class CapiClient {
  constructor({
    datasetId,
    accessToken,
    apiVersion = 'v25.0',
    testEventCode = null,
    transport = fetch,
    maxRetries = 2,
  }) {
    if (!datasetId || !accessToken) {
      throw new Error('CapiClient needs datasetId and accessToken');
    }
    this.url = `https://graph.facebook.com/${apiVersion}/${datasetId}/events`;
    this.accessToken = accessToken;
    this.testEventCode = testEventCode;
    this.transport = transport;
    this.maxRetries = maxRetries;
  }

  buildEvent({ event_name, event_id, event_time, action_source, event_source_url, user_data, custom_data }) {
    return {
      event_name,
      event_id,
      event_time: event_time ?? Math.floor(Date.now() / 1000),
      action_source: action_source ?? 'website',
      ...(event_source_url ? { event_source_url } : {}),
      user_data: hashUserData(user_data),
      ...(custom_data ? { custom_data } : {}),
    };
  }

  /** POST one event; retries on network errors / 5xx with backoff. */
  async send(rawEvent) {
    const body = {
      data: [this.buildEvent(rawEvent)],
      access_token: this.accessToken,
      ...(this.testEventCode ? { test_event_code: this.testEventCode } : {}),
    };

    let lastErr;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
      try {
        const res = await this.transport(this.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok) return json; // { events_received: 1, fbtrace_id: ... }
        // 4xx = our payload is wrong; retrying won't help
        if (res.status < 500) {
          const msg = json?.error?.message ?? `HTTP ${res.status}`;
          throw Object.assign(new Error(`CAPI rejected event: ${msg}`), { fatal: true });
        }
        lastErr = new Error(`CAPI HTTP ${res.status}`);
      } catch (err) {
        if (err.fatal) throw err;
        lastErr = err;
      }
    }
    throw lastErr;
  }
}
