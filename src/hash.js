import { createHash } from 'node:crypto';

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

// Meta requires customer information parameters to be normalized before
// hashing — each field has its own normalization rule.
// https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/customer-information-parameters

const normalizers = {
  em: (v) => v.trim().toLowerCase(),
  // digits only, no leading zeros/plus; country code must already be present
  ph: (v) => v.replace(/[^0-9]/g, '').replace(/^0+/, ''),
  fn: (v) => v.trim().toLowerCase(),
  ln: (v) => v.trim().toLowerCase(),
  ct: (v) => v.trim().toLowerCase().replace(/[^a-z]/g, ''),
  st: (v) => v.trim().toLowerCase().replace(/[^a-z]/g, ''),
  zp: (v) => v.trim().toLowerCase().replace(/\s/g, '').split('-')[0],
  country: (v) => v.trim().toLowerCase(),
  external_id: (v) => v.trim(),
  ge: (v) => v.trim().toLowerCase().slice(0, 1),
  db: (v) => v.replace(/[^0-9]/g, ''),
};

// Fields Meta accepts UNhashed — pass through as-is.
const PLAIN_FIELDS = new Set([
  'client_ip_address',
  'client_user_agent',
  'fbc',
  'fbp',
  'subscription_id',
  'fb_login_id',
]);

/**
 * Turn raw user_data (plain email/phone/etc.) into CAPI-ready user_data:
 * PII fields normalized + SHA-256 hashed, technical fields passed through.
 * Unknown fields are dropped (never forward stray PII by accident).
 */
export function hashUserData(raw = {}) {
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined || value === null || value === '') continue;
    if (PLAIN_FIELDS.has(key)) {
      out[key] = String(value);
    } else if (normalizers[key]) {
      const normalized = normalizers[key](String(value));
      if (normalized) out[key] = sha256(normalized);
    }
    // anything else: intentionally dropped
  }
  return out;
}

export { sha256 };
