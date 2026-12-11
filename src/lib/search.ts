import type { Landmark } from '@/src/types/app';

export function normalizeArabic(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F\u0670]/g, '') // remove tashkeel
    .replace(/\s+/g, ' ');
}

export function searchLandmarks(landmarks: Landmark[], query: string): Landmark[] {
  const normalized = normalizeArabic(query);
  if (!normalized) {
    return landmarks;
  }

  const tokens = normalized.split(' ').filter(Boolean);
  return landmarks.filter((lm) => {
    const haystack = normalizeArabic(
      [lm.name, ...lm.keywords].join(' ')
    );
    return tokens.every((token) => haystack.includes(token));
  });
}
