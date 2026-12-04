// Ported from T3 Code (MIT), packages/shared/src/String.ts @ ab3a3cd1.
export function truncate(text: string, maxLength = 50): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) {
    return trimmed;
  }

  return `${trimmed.slice(0, maxLength)}...`;
}
