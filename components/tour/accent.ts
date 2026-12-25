// Cor de destaque da ajuda. Usa a cor secundária configurada, desde que dê para enxergar no cartão grafite.
// A mesma variável é escrita pela marca (dourado) e pela paleta da interface (às vezes quase preta).

export const FALLBACK = '#D4AF37';
const CARD = '#18181b';

function luminance(hex: string): number | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const full = m[1].length === 3 ? [...m[1]].map(c => c + c).join('') : m[1];
  const [r, g, b] = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  if (x === null || y === null) return 0;
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function pickAccent(configured: string): { color: string; ink: string } {
  const color = contrast(configured, CARD) >= 4.5 ? configured.trim() : FALLBACK;
  return { color, ink: contrast(color, '#000000') >= contrast(color, '#ffffff') ? '#000000' : '#ffffff' };
}

export function accentStyle(): Record<string, string> {
  const { color, ink } = pickAccent(getComputedStyle(document.documentElement).getPropertyValue('--color-secondary'));
  return { '--tbt-cor': color, '--tbt-tinta': ink };
}
