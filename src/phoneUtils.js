'use strict';

/**
 * Normalize a phone number to WhatsApp format (digits only, with country code)
 * Handles: +international, 00-prefixed, leading-0 local, and bare numbers
 */
function normalizePhone(phone, defaultCountryCode = '91') {
  const raw = String(phone || '').trim();

  // Strip visual formatting (spaces, dashes, dots, parens) but keep leading + or 00
  let cleaned = raw.replace(/[\s\-\.\(\)]/g, '');

  const explicit = cleaned.startsWith('+') || cleaned.startsWith('00');
  let digits = cleaned.replace(/^\+|^00/, '').replace(/\D/g, '');
  const cc = String(defaultCountryCode || '').replace(/\D/g, '');
  if (!digits) return '';
  if (explicit) return digits;

  // A 10-digit number is local to the selected country. For longer input,
  // retain the prefix before its final 10 digits as the calling code.
  if (digits.length === 11 && digits.startsWith('0')) return cc + digits.slice(1);
  if (digits.length === 10) return cc + digits;
  if (digits.length > 10 && digits.length <= 15) return digits;
  return '';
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
    const normalized = normalizePhone(part, defaultCountryCode);
    if (normalized && normalized.length >= 7 && normalized.length <= 15) valid.push(normalized);
    else invalid.push(part);
  }

  // Deduplicate preserving order
  const unique = [...new Set(valid)];

  return { valid: unique, invalid, total: parts.length, formatted: unique.join('\n') };
}

module.exports = { normalizePhone, parseBulkNumbers };
