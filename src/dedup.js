import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Dedup store keyed on `${event_name}:${event_id}` (Meta dedups on the pair,
 * so we mirror that). TTL window; optional JSON file persistence so a relay
 * restart can't double-fire events either.
 *
 * An entry is written ONLY after Meta accepted the event — a failed upstream
 * POST leaves the key free, so the caller's retry goes through. Concurrent
 * duplicates while a send is in flight are blocked via `pending`.
 */
export class DedupStore {
  constructor({ windowMs = 24 * 60 * 60 * 1000, file = null, now = Date.now } = {}) {
    this.windowMs = windowMs;
    this.file = file;
    this.now = now;
    this.sent = new Map();     // key -> timestamp of accepted send
    this.pending = new Set();  // keys with a send in flight
    if (file) this.#load();
  }

  key(eventName, eventId) {
    return `${eventName}:${eventId}`;
  }

  /** Returns 'duplicate' | 'in_flight' | 'fresh'. Marks fresh keys in-flight. */
  claim(eventName, eventId) {
    const k = this.key(eventName, eventId);
    this.#sweep();
    if (this.sent.has(k)) return 'duplicate';
    if (this.pending.has(k)) return 'in_flight';
    this.pending.add(k);
    return 'fresh';
  }

  /** Upstream accepted: record timestamp, persist, release in-flight lock. */
  commit(eventName, eventId) {
    const k = this.key(eventName, eventId);
    this.pending.delete(k);
    this.sent.set(k, this.now());
    this.#persist();
  }

  /** Upstream failed: release the lock so a retry can go through. */
  release(eventName, eventId) {
    this.pending.delete(this.key(eventName, eventId));
  }

  size() {
    this.#sweep();
    return this.sent.size;
  }

  #sweep() {
    const cutoff = this.now() - this.windowMs;
    for (const [k, ts] of this.sent) {
      if (ts < cutoff) this.sent.delete(k);
    }
  }

  #load() {
    try {
      const data = JSON.parse(readFileSync(this.file, 'utf8'));
      for (const [k, ts] of Object.entries(data)) this.sent.set(k, ts);
      this.#sweep();
    } catch {
      /* no file yet — fine */
    }
  }

  #persist() {
    if (!this.file) return;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSync(this.file, JSON.stringify(Object.fromEntries(this.sent)));
    } catch (err) {
      console.error('[dedup] persist failed:', err.message);
    }
  }
}
