import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashUserData, sha256 } from '../src/hash.js';

test('email is trimmed, lowercased, then hashed', () => {
  const { em } = hashUserData({ em: '  John.Doe@Example.COM ' });
  assert.equal(em, sha256('john.doe@example.com'));
});

test('phone keeps digits only, drops leading zeros', () => {
  const { ph } = hashUserData({ ph: '+1 (720) 696-9921' });
  assert.equal(ph, sha256('17206969921'));
  const { ph: ph2 } = hashUserData({ ph: '007 720 696' });
  assert.equal(ph2, sha256('7720696'));
});

test('technical fields pass through unhashed', () => {
  const out = hashUserData({ client_ip_address: '1.2.3.4', client_user_agent: 'UA', fbp: 'fb.1.123.456' });
  assert.deepEqual(out, { client_ip_address: '1.2.3.4', client_user_agent: 'UA', fbp: 'fb.1.123.456' });
});

test('unknown fields are dropped, empty values skipped', () => {
  const out = hashUserData({ em: '', random_pii: 'secret', ph: null });
  assert.deepEqual(out, {});
});

test('zip: first 5 / pre-dash segment, no spaces', () => {
  assert.equal(hashUserData({ zp: ' 98121-4402 ' }).zp, sha256('98121'));
});
