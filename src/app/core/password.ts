export interface PasswordOpts { length: number; upper: boolean; lower: boolean; digits: boolean; symbols: boolean; noSimilar: boolean; }

export const DEFAULT_PASSWORD: PasswordOpts = { length: 20, upper: true, lower: true, digits: true, symbols: true, noSimilar: true };

const SIMILAR = /[Il1O0o|`'"]/g;
const SETS = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lower: 'abcdefghijklmnopqrstuvwxyz',
  digits: '0123456789',
  symbols: '!#$%&*+-=?@^_~.,:;()[]{}<>/',
};

function sets(o: PasswordOpts): string[] {
  return (Object.keys(SETS) as (keyof typeof SETS)[])
    .filter((k) => o[k])
    .map((k) => (o.noSimilar ? SETS[k].replace(SIMILAR, '') : SETS[k]));
}

/** Gleichverteilte Zufallszahl 0..n-1 aus der Krypto-Quelle (ohne Modulo-Verzerrung). */
function rand(n: number): number {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / n) * n;
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % n;
}

/** Zufälliges Passwort, das aus jeder gewählten Zeichengruppe mindestens ein Zeichen enthält. */
export function generatePassword(o: PasswordOpts): string {
  const groups = sets(o);
  if (!groups.length) return '';
  const pool = groups.join('');
  const len = Math.max(o.length, groups.length);
  const chars = groups.map((g) => g[rand(g.length)]);
  while (chars.length < len) chars.push(pool[rand(pool.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/** Stärke in Bit für ein zufällig erzeugtes Passwort. */
export function passwordBits(o: PasswordOpts): number {
  const pool = sets(o).join('').length;
  return pool ? Math.round(o.length * Math.log2(pool)) : 0;
}

export function strengthLabel(bits: number): { level: number; text: string } {
  if (bits < 50) return { level: 1, text: 'Schwach' };
  if (bits < 75) return { level: 2, text: 'Mittel' };
  if (bits < 100) return { level: 3, text: 'Stark' };
  return { level: 4, text: 'Sehr stark' };
}
