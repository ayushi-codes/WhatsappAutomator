'use strict';

/**
 * Normalize any phone number input to WhatsApp format (digits@c.us)
 * Handles: +international, 0-prefixed local, bare digits
 */
function normalizePhone(input, defaultCC = '91') {
  if (!input) return null;
  let cleaned = String(input).trim();

  if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1).replace(/\D/g, '');
  } else {
    cleaned = cleaned.replace(/\D/g, '');
    if (!cleaned) return null;

    if (cleaned.startsWith('00')) {
      // International format with 00 prefix
      cleaned = cleaned.slice(2);
    } else if (cleaned.startsWith('0')) {
      // Local format with leading 0 → replace with CC
      cleaned = defaultCC + cleaned.slice(1);
    } else if (cleaned.length <= 10) {
      // Short number → prepend CC
      cleaned = defaultCC + cleaned;
    }
    // Otherwise treat as full number already
  }

  if (!cleaned || cleaned.length < 7 || cleaned.length > 15) return null;
  return cleaned + '@c.us';
}

/**
 * Parse bulk pasted text into WhatsApp numbers.
 * Splits on newlines, commas, semicolons, tabs.
 */
function parseBulkNumbers(text, defaultCC = '91') {
  if (!text) return { valid: [], invalid: [] };
  const tokens = text
    .split(/[\n,;\t]+/)
    .map(t => t.trim())
    .filter(Boolean);

  const valid = [];
  const invalid = [];
  const seen = new Set();

  for (const token of tokens) {
    const normalized = normalizePhone(token, defaultCC);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      valid.push(normalized);
    } else if (!normalized) {
      invalid.push(token);
    }
  }

  return { valid, invalid };
}

/** Strip @c.us for display */
function displayPhone(waPhone) {
  return String(waPhone).replace('@c.us', '');
}

module.exports = { normalizePhone, parseBulkNumbers, displayPhone };
