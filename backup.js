// The backup file: gzip, one JSON value per line. First what it is, then ["table", row], last how many rows of each.
// A file without that last line, or with other numbers, is damaged and is never used.
const enc = new TextEncoder();
export async function pack(head, rows) {
  const gz = new CompressionStream('gzip'), out = new Response(gz.readable).arrayBuffer(), w = gz.writable.getWriter(), end = {};
  await w.write(enc.encode(JSON.stringify({ aboqoura: 1, ...head }) + '\n'));
  for await (const [t, r] of rows) { end[t] = (end[t] || 0) + 1; await w.write(enc.encode(JSON.stringify([t, r]) + '\n')); }
  await w.write(enc.encode(JSON.stringify({ end }) + '\n'));
  await w.close();
  return { bytes: new Uint8Array(await out), counts: end };
}
// Reads the whole file and gives its rows only if every one of them is there; otherwise throws.
export async function unpack(bytes) {
  const text = new Response(bytes).body.pipeThrough(new DecompressionStream('gzip')).pipeThrough(new TextDecoderStream());
  const rows = [], counts = {}; let head = null, end = null, left = '';
  const line = (l) => {
    if (!l) return;
    const v = JSON.parse(l);
    if (!head) { if (v?.aboqoura !== 1) throw new Error('not a backup'); head = v; } else if (Array.isArray(v)) { rows.push(v); counts[v[0]] = (counts[v[0]] || 0) + 1; } else end = v.end;
  };
  for await (const part of text) { const all = (left + part).split('\n'); left = all.pop(); all.forEach(line); }
  line(left);
  const kinds = new Set([...Object.keys(counts), ...Object.keys(end || {})]);
  if (!head || !end || [...kinds].some((k) => counts[k] !== end[k])) throw new Error('damaged backup');
  return { head, rows, counts };
}
export const toText = (buf) => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
export const fromText = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
// Which daily backups stay: the last 30, and the first of each month for a year. `days`: newest first.
export function keep(days) {
  const months = new Map(); for (const d of days) months.set(d.slice(0, 7), d); // the last one written wins: the month's earliest
  return new Set([...days.slice(0, 30), ...[...months.values()].slice(0, 12)]);
}
