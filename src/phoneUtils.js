'use strict';

/**
 * Normalize a phone number to WhatsApp format (digits only, with country code)
 * Handles: +international, 00-prefixed, leading-0 local, and bare numbers
 */
function normalizePhone(phone, defaultCountryCode = '91') {
  let raw = phone.toString().trim();

  // Strip visual formatting (spaces, dashes, dots, parens) but keep leading + or 00
  let cleaned = raw.replace(/[\s\-\.\(\)]/g, '');

  if (cleaned.startsWith('+')) {
    // International: +919876543210 → 919876543210
    cleaned = cleaned.substring(1).replace(/\D/g, '');
  } else if (cleaned.startsWith('00')) {
    // 00-prefix international: 00919876543210 → 919876543210
    cleaned = cleaned.substring(2).replace(/\D/g, '');
  } else if (cleaned.startsWith('0')) {
    // Local leading zero: 09876543210 → CC + 9876543210
    cleaned = defaultCountryCode + cleaned.substring(1).replace(/\D/g, '');
  } else {
    cleaned = cleaned.replace(/\D/g, '');
    const cc = String(defaultCountryCode || '').replace(/\D/g, '');

    // Bare number: 9876543210 → CC + 9876543210
    // Already-normalized numbers must not receive the country code again.
    if (cc && cleaned.length > cc.length && cleaned.startsWith(cc)) {
      // Keep an existing country code.
    } else if (cleaned && cc) {
      cleaned = cc + cleaned;
    }
  }

  return cleaned;
}

/**
 * Parse a bulk-pasted blob of phone numbers.
 * Splits on newlines, commas, semicolons, tabs, pipes.
 * Returns { valid: string[], invalid: string[], total: number }
 */
function parseBulkNumbers(text, defaultCountryCode = '91') {
  if (!text || !text.trim()) return { valid: [], invalid: [], total: 0 };

  const parts = text
    .split(/[\n,;\t|]+/)
    .map(p => p.trim())
    .filter(p => p.length > 0);

  const valid = [];
  const invalid = [];

  for (const part of parts) {
    // A valid phone entry has at least 7 digits after stripping formatting
    const digitsOnly = part.replace(/[\s\+\-\.\(\)]/g, '').replace(/\D/g, '');
    if (digitsOnly.length >= 7 && digitsOnly.length <= 15) {
      valid.push(normalizePhone(part, defaultCountryCode));
    } else {
      invalid.push(part);
    }
  }

  // Deduplicate preserving order
  const unique = [...new Set(valid)];

  return { valid: unique, invalid, total: parts.length };
}

module.exports = { normalizePhone, parseBulkNumbers };
