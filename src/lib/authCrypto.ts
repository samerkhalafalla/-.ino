const ARABIC_DIGITS: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

export function normalizeDigits(input: string): string {
  return input
    .trim()
    .replace(/[٠-٩]/g, (ch) => ARABIC_DIGITS[ch] ?? ch)
    .replace(/\s+/g, '');
}

export function validateEgyptianPhone(phone: string): { ok: boolean; normalized: string; error?: string } {
  const normalized = normalizeDigits(phone).replace(/[^\d+]/g, '');
  const digitsOnly = normalized.replace(/\D/g, '');
  if (digitsOnly.length < 10 || digitsOnly.length > 13) {
    return {
      ok: false,
      normalized,
      error: 'يرجى إدخال رقم موبايل صحيح (11 رقماً، مثال: 01012345678).',
    };
  }
  return { ok: true, normalized };
}

export function validateNationalId(id: string): { ok: boolean; normalized: string; error?: string } {
  const normalized = normalizeDigits(id).replace(/\D/g, '');
  if (!/^\d{14}$/.test(normalized)) {
    return {
      ok: false,
      normalized,
      error: 'رقم البطاقة القومي يجب أن يتكون من 14 رقماً صحيحاً.',
    };
  }
  return { ok: true, normalized };
}

function fallbackDigestHex(text: string): string {
  // Deterministic 64-bit mixing fallback when SubtleCrypto is unavailable on plain HTTP
  let h1 = 0xdeadbeef ^ text.length;
  let h2 = 0x41c6ce57 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

async function sha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(text);
    const buf = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return fallbackDigestHex(text);
}

export async function hashPassword(password: string, existingSalt?: string): Promise<string> {
  const salt =
    existingSalt ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14));
  const digest = await sha256Hex(`${salt}:${password}`);
  return `${salt}:${digest}`;
}

export async function verifyPasswordHash(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedDigest] = storedHash.split(':');
  if (!salt || !expectedDigest) return false;
  const candidate = await sha256Hex(`${salt}:${password}`);
  return candidate === expectedDigest;
}
