import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DedupStore } from '../src/dedup.js';

test('same event_id within window is a duplicate; different name is not', () => {
  const d = new DedupStore();
  assert.equal(d.claim('Purchase', 'evt-1'), 'fresh');
  d.commit('Purchase', 'evt-1');
  assert.equal(d.claim('Purchase', 'evt-1'), 'duplicate');
  assert.equal(d.claim('Lead', 'evt-1'), 'fresh'); // Meta dedups on (name,id) pair
});

test('in-flight duplicate is blocked, failed send frees the key', () => {
  const d = new DedupStore();
  assert.equal(d.claim('Lead', 'evt-2'), 'fresh');
  assert.equal(d.claim('Lead', 'evt-2'), 'in_flight');
  d.release('Lead', 'evt-2'); // upstream failed
  assert.equal(d.claim('Lead', 'evt-2'), 'fresh'); // retry allowed
});

test('entries expire after the window', () => {
  let clock = 1_000_000;
  const d = new DedupStore({ windowMs: 1000, now: () => clock });
  d.claim('Lead', 'evt-3');
  d.commit('Lead', 'evt-3');
  assert.equal(d.claim('Lead', 'evt-3'), 'duplicate');
  clock += 1500;
  assert.equal(d.claim('Lead', 'evt-3'), 'fresh');
});
