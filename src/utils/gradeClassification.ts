export const GRADE_NUMBERS = ['6', '7', '8', '9'] as const;
export type GradeNumber = (typeof GRADE_NUMBERS)[number];

export const GRADE_OPTIONS = [
  { value: 'LỚP 6', number: '6' as GradeNumber, label: 'Khối 6' },
  { value: 'LỚP 7', number: '7' as GradeNumber, label: 'Khối 7' },
  { value: 'LỚP 8', number: '8' as GradeNumber, label: 'Khối 8' },
  { value: 'LỚP 9', number: '9' as GradeNumber, label: 'Khối 9' },
] as const;

export function extractGradeNumber(raw?: string): GradeNumber | null {
  if (!raw) return null;
  const cleaned = String(raw).trim().toUpperCase();
  const match = cleaned.match(/\b([6789])\b|LỚP\s*([6789])|KHỐI\s*([6789])|^([6789])[A-Z]/i);
  const digit = match?.[1] || match?.[2] || match?.[3] || match?.[4];
  if (digit === '6' || digit === '7' || digit === '8' || digit === '9') {
    return digit;
  }
  return null;
}

export function normalizeGradeValue(raw?: string, fallback: string = 'LỚP 9'): string {
  const num = extractGradeNumber(raw);
  if (num) return `LỚP ${num}`;
  const trimmed = String(raw || '').trim().toUpperCase().slice(0, 40);
  return trimmed || fallback;
}

export function formatGradeDisplay(raw?: string): string {
  const num = extractGradeNumber(raw);
  if (num) return `Khối ${num}`;
  return String(raw || '').trim() || 'Chưa phân khối';
}

export function cleanClassFilterName(raw?: string): string {
  return String(raw || '')
    .trim()
    .replace(/^lớp\s+/i, '')
    .replace(/\s+/g, ' ')
    .slice(0, 40);
}

export function normalizeClassFilterKey(raw?: string): string {
  return cleanClassFilterName(raw).toUpperCase();
}
