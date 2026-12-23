/* Archive ZIP, sans compression. */

const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; return c >>> 0; });
export const crc32 = (b: Uint8Array) => { let c = ~0; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
/** Nombres sur 2 ou 4 octets, le plus petit d'abord. */
const bytes = (...v: [value: number, size: 2 | 4][]) => v.flatMap(([n, size]) => Array.from({ length: size }, (_, i) => (n >>> (8 * i)) & 255));

export function zip(files: [name: string, data: Uint8Array][], at = new Date()): Blob {
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1), day = ((at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  const body: number[] = [], dir: number[] = [];
  for (const [name, data] of files) {
    const n = [...new TextEncoder().encode(name)];
    // Version, noms en UTF-8, sans compression, date, somme de contrôle, tailles.
    const same = bytes([20, 2], [0x800, 2], [0, 2], [time, 2], [day, 2], [crc32(data), 4], [data.length, 4], [data.length, 4], [n.length, 2], [0, 2]);
    dir.push(...bytes([0x02014b50, 4], [20, 2]), ...same, ...bytes([0, 2], [0, 2], [0, 2], [0, 4], [body.length, 4]), ...n);
    body.push(...bytes([0x04034b50, 4]), ...same, ...n);
    for (const x of data) body.push(x);
  }
  const end = bytes([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [dir.length, 4], [body.length, 4], [0, 2]);
  return new Blob([new Uint8Array([...body, ...dir, ...end])], { type: 'application/zip' });
}
