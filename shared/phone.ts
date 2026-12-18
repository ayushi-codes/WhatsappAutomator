import type { BulkParseSummary, CountryOption, ParsedBulkLine } from './types.ts';

export const COUNTRIES: CountryOption[] = [
  { iso: 'IN', name: 'India', dialCode: '91', sampleNationalLength: 10 },
  { iso: 'US', name: 'United States', dialCode: '1', sampleNationalLength: 10 },
  { iso: 'CA', name: 'Canada', dialCode: '1', sampleNationalLength: 10 },
  { iso: 'GB', name: 'United Kingdom', dialCode: '44', sampleNationalLength: 10 },
  { iso: 'AE', name: 'United Arab Emirates', dialCode: '971', sampleNationalLength: 9 },
  { iso: 'AU', name: 'Australia', dialCode: '61', sampleNationalLength: 9 },
  { iso: 'SG', name: 'Singapore', dialCode: '65', sampleNationalLength: 8 },
  { iso: 'DE', name: 'Germany', dialCode: '49', sampleNationalLength: 10 },
  { iso: 'FR', name: 'France', dialCode: '33', sampleNationalLength: 9 },
  { iso: 'SA', name: 'Saudi Arabia', dialCode: '966', sampleNationalLength: 9 },
  { iso: 'BR', name: 'Brazil', dialCode: '55', sampleNationalLength: 11 },
  { iso: 'ID', name: 'Indonesia', dialCode: '62', sampleNationalLength: 10 },
  { iso: 'MY', name: 'Malaysia', dialCode: '60', sampleNationalLength: 9 },
  { iso: 'PK', name: 'Pakistan', dialCode: '92', sampleNationalLength: 10 },
  { iso: 'BD', name: 'Bangladesh', dialCode: '880', sampleNationalLength: 10 },
  { iso: 'PH', name: 'Philippines', dialCode: '63', sampleNationalLength: 10 },
  { iso: 'ZA', name: 'South Africa', dialCode: '27', sampleNationalLength: 9 },
  { iso: 'NG', name: 'Nigeria', dialCode: '234', sampleNationalLength: 10 },
  { iso: 'JP', name: 'Japan', dialCode: '81', sampleNationalLength: 10 },
  { iso: 'MX', name: 'Mexico', dialCode: '52', sampleNationalLength: 10 },
  { iso: 'ES', name: 'Spain', dialCode: '34', sampleNationalLength: 9 },
  { iso: 'IT', name: 'Italy', dialCode: '39', sampleNationalLength: 10 },
  { iso: 'NL', name: 'Netherlands', dialCode: '31', sampleNationalLength: 9 },
  { iso: 'NZ', name: 'New Zealand', dialCode: '64', sampleNationalLength: 9 },
];

// Sorted longest dialCode first for prefix matching on explicit international numbers
const DIAL_CODES_DESC = Array.from(new Set(COUNTRIES.map((c) => c.dialCode))).sort(
  (a, b) => b.length - a.length
);

export interface NormalizedPhoneResult {
  valid: boolean;
  raw: string;
  countryCode: string;
  nationalNumber: string;
  normalizedPhone: string; // "+<countryCode><nationalNumber>" or ""
  detectionMethod:
    | 'default_applied'
    | 'detected_rtl'
    | 'explicit_international'
    | 'manual_override'
    | 'invalid';
  errorReason?: string;
}

/**
 * Normalizes a phone number according to right-to-left country code detection:
 * - Preserves explicit international numbers (+ or 00 prefix).
 * - If no explicit prefix and > 10 digits (11-14): last 10 digits are national number, preceding digits are country code.
 * - If 10 digits (or 11 digits with leading trunk 0): applies defaultCountryCode.
 */
export function normalizePhoneNumber(
  rawInput: string,
  defaultCountryCode: string = '91',
  manualCountryCodeOverride?: string
): NormalizedPhoneResult {
  const raw = (rawInput ?? '').trim();
  const cleanDefault = defaultCountryCode.replace(/\D/g, '') || '91';

  if (!raw) {
    return {
      valid: false,
      raw,
      countryCode: '',
      nationalNumber: '',
      normalizedPhone: '',
      detectionMethod: 'invalid',
      errorReason: 'Empty phone number',
    };
  }

  // Reject inputs with letters (except optional WhatsApp JID suffix like @c.us / @s.whatsapp.net)
  const withoutJid = raw.replace(/@(c\.us|s\.whatsapp\.net)$/i, '').trim();
  if (/[a-zA-Z]/.test(withoutJid)) {
    return {
      valid: false,
      raw,
      countryCode: '',
      nationalNumber: '',
      normalizedPhone: '',
      detectionMethod: 'invalid',
      errorReason: 'Contains alphabetic characters',
    };
  }

  const hasPlus = withoutJid.startsWith('+');
  const hasDoubleZero = withoutJid.startsWith('00');
  const isExplicitInternational = hasPlus || hasDoubleZero || raw.includes('@c.us') || raw.includes('@s.whatsapp.net');

  let digits = withoutJid.replace(/\D/g, '');
  if (hasDoubleZero && digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  // Manual country code override path
  if (manualCountryCodeOverride !== undefined && manualCountryCodeOverride.trim() !== '') {
    const overrideCC = manualCountryCodeOverride.replace(/\D/g, '');
    if (!overrideCC || overrideCC.length > 4) {
      return {
        valid: false,
        raw,
        countryCode: overrideCC,
        nationalNumber: digits,
        normalizedPhone: '',
        detectionMethod: 'invalid',
        errorReason: 'Invalid manual country code',
      };
    }

    // Extract national digits from the right (up to 10 digits, or strip existing prefix if needed)
    let national = digits;
    if (digits.length > 10) {
      national = digits.slice(-10);
    } else if (digits.length === 11 && digits.startsWith('0')) {
      national = digits.slice(1);
    }

    if (national.length < 7 || national.length > 12) {
      return {
        valid: false,
        raw,
        countryCode: overrideCC,
        nationalNumber: national,
        normalizedPhone: '',
        detectionMethod: 'invalid',
        errorReason: `National part must be 7-12 digits (got ${national.length})`,
      };
    }

    return {
      valid: true,
      raw,
      countryCode: overrideCC,
      nationalNumber: national,
      normalizedPhone: `+${overrideCC}${national}`,
      detectionMethod: 'manual_override',
    };
  }

  if (!digits) {
    return {
      valid: false,
      raw,
      countryCode: '',
      nationalNumber: '',
      normalizedPhone: '',
      detectionMethod: 'invalid',
      errorReason: 'No digits found',
    };
  }

  // Explicit international number (+ or 00 or WhatsApp JID) -> preserve exact international number
  if (isExplicitInternational) {
    if (digits.length < 8 || digits.length > 15) {
      return {
        valid: false,
        raw,
        countryCode: '',
        nationalNumber: digits,
        normalizedPhone: '',
        detectionMethod: 'invalid',
        errorReason: `International number must be 8-15 digits (got ${digits.length})`,
      };
    }

    // Try matching known country code prefix first, fallback to RTL 10-digit split if > 10 digits
    let detectedCC = DIAL_CODES_DESC.find((code) => digits.startsWith(code)) || '';
    let national = '';

    if (detectedCC && digits.length - detectedCC.length >= 6) {
      national = digits.slice(detectedCC.length);
    } else if (digits.length > 10) {
      detectedCC = digits.slice(0, digits.length - 10);
      national = digits.slice(-10);
    } else {
      detectedCC = cleanDefault;
      national = digits;
      return {
        valid: true,
        raw,
        countryCode: detectedCC,
        nationalNumber: national,
        normalizedPhone: `+${digits}`,
        detectionMethod: 'explicit_international',
      };
    }

    return {
      valid: true,
      raw,
      countryCode: detectedCC,
      nationalNumber: national,
      normalizedPhone: `+${digits}`,
      detectionMethod: 'explicit_international',
    };
  }

  // Handle single leading trunk zero on 11-digit local numbers (e.g. 09876543210 -> 9876543210)
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  // Exact 10-digit local national number -> apply selected default country code
  if (digits.length === 10) {
    return {
      valid: true,
      raw,
      countryCode: cleanDefault,
      nationalNumber: digits,
      normalizedPhone: `+${cleanDefault}${digits}`,
      detectionMethod: 'default_applied',
    };
  }

  // >10 digits without explicit "+": detect country code by counting from the right (last 10 = national)
  if (digits.length >= 11 && digits.length <= 14) {
    const national = digits.slice(-10);
    const detectedCC = digits.slice(0, digits.length - 10);

    if (detectedCC.startsWith('0')) {
      return {
        valid: false,
        raw,
        countryCode: detectedCC,
        nationalNumber: national,
        normalizedPhone: '',
        detectionMethod: 'invalid',
        errorReason: 'Country code cannot start with 0',
      };
    }

    return {
      valid: true,
      raw,
      countryCode: detectedCC,
      nationalNumber: national,
      normalizedPhone: `+${detectedCC}${national}`,
      detectionMethod: 'detected_rtl',
    };
  }

  return {
    valid: false,
    raw,
    countryCode: '',
    nationalNumber: digits,
    normalizedPhone: '',
    detectionMethod: 'invalid',
    errorReason:
      digits.length < 10
        ? `Too short (${digits.length} digits; expected 10 national digits or +country code)`
        : `Too long (${digits.length} digits; max 15 E.164 digits)`,
  };
}

/**
 * Parses bulk pasted text (newline, comma, or semicolon separated, optional "Name, Number" or "Name | Number")
 */
export function parseBulkNumbers(
  text: string,
  defaultCountryCode: string,
  existingNormalizedPhones: Set<string> = new Set(),
  manualOverrides: Record<number, string> = {}
): BulkParseSummary {
  const rawChunks = text
    .split(/\r?\n|;/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const lines: string[] = [];
  for (const chunk of rawChunks) {
    if (chunk.includes(',')) {
      const parts = chunk.split(',').map((p) => p.trim()).filter(Boolean);
      const isNamePhonePair =
        parts.length === 2 &&
        ((/[a-zA-Z]/.test(parts[0]) && !/[a-zA-Z]/.test(parts[1])) ||
          (/[a-zA-Z]/.test(parts[1]) && !/[a-zA-Z]/.test(parts[0])));
      if (isNamePhonePair) {
        lines.push(chunk);
      } else {
        lines.push(...parts);
      }
    } else {
      lines.push(chunk);
    }
  }

  const seenInPaste = new Set<string>();
  const items: ParsedBulkLine[] = [];

  let validCount = 0;
  let duplicateInPasteCount = 0;
  let duplicateExistingCount = 0;
  let invalidCount = 0;

  lines.forEach((rawLine, index) => {
    const lineNumber = index + 1;

    // Support "Name, +919876543210" or "Name | 9876543210" or "Name\t9876543210"
    let name = '';
    let phonePart = rawLine;

    const tabOrPipe = rawLine.split(/\t|\|/);
    if (tabOrPipe.length >= 2) {
      const firstHasDigits = /\d{6,}/.test(tabOrPipe[0]);
      if (firstHasDigits) {
        phonePart = tabOrPipe[0].trim();
        name = tabOrPipe[1].trim();
      } else {
        name = tabOrPipe[0].trim();
        phonePart = tabOrPipe[1].trim();
      }
    } else if (rawLine.includes(',')) {
      const parts = rawLine.split(',').map((p) => p.trim()).filter(Boolean);
      if (parts.length === 2) {
        const firstIsName = /[a-zA-Z]/.test(parts[0]) && !/[a-zA-Z]/.test(parts[1]);
        const secondIsName = /[a-zA-Z]/.test(parts[1]) && !/[a-zA-Z]/.test(parts[0]);
        if (firstIsName) {
          name = parts[0];
          phonePart = parts[1];
        } else if (secondIsName) {
          phonePart = parts[0];
          name = parts[1];
        } else {
          // Both look like numbers on same line -> handle first, or split
          phonePart = parts[0];
        }
      }
    }

    const override = manualOverrides[lineNumber];
    const norm = normalizePhoneNumber(phonePart, defaultCountryCode, override);

    if (!norm.valid) {
      invalidCount++;
      items.push({
        lineNumber,
        raw: rawLine,
        name,
        countryCode: norm.countryCode,
        nationalNumber: norm.nationalNumber,
        normalizedPhone: '',
        detectionMethod: 'invalid',
        status: 'invalid',
        errorReason: norm.errorReason,
      });
      return;
    }

    if (seenInPaste.has(norm.normalizedPhone)) {
      duplicateInPasteCount++;
      items.push({
        lineNumber,
        raw: rawLine,
        name,
        countryCode: norm.countryCode,
        nationalNumber: norm.nationalNumber,
        normalizedPhone: norm.normalizedPhone,
        detectionMethod: norm.detectionMethod,
        status: 'duplicate_in_paste',
      });
      return;
    }

    seenInPaste.add(norm.normalizedPhone);

    if (existingNormalizedPhones.has(norm.normalizedPhone)) {
      duplicateExistingCount++;
      items.push({
        lineNumber,
        raw: rawLine,
        name,
        countryCode: norm.countryCode,
        nationalNumber: norm.nationalNumber,
        normalizedPhone: norm.normalizedPhone,
        detectionMethod: norm.detectionMethod,
        status: 'duplicate_existing',
      });
      return;
    }

    validCount++;
    items.push({
      lineNumber,
      raw: rawLine,
      name,
      countryCode: norm.countryCode,
      nationalNumber: norm.nationalNumber,
      normalizedPhone: norm.normalizedPhone,
      detectionMethod: norm.detectionMethod,
      status: 'valid',
    });
  });

  return {
    items,
    validCount,
    duplicateInPasteCount,
    duplicateExistingCount,
    invalidCount,
  };
}

export function toWhatsAppJid(normalizedPhone: string): string {
  const digits = normalizedPhone.replace(/\D/g, '');
  return `${digits}@c.us`;
}

export function formatPhoneDisplay(normalizedPhone: string, countryCode?: string): string {
  const digits = normalizedPhone.replace(/\D/g, '');
  if (!digits) return normalizedPhone;
  if (countryCode && digits.startsWith(countryCode)) {
    const rest = digits.slice(countryCode.length);
    if (rest.length === 10) {
      return `+${countryCode} ${rest.slice(0, 5)} ${rest.slice(5)}`;
    }
    return `+${countryCode} ${rest}`;
  }
  return `+${digits}`;
}
