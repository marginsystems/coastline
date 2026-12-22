export type ContactRow = [kind: number, id: number, x: number, z: number, yaw: number, vx: number, vz: number, spin: number];
export type ContactFrame = { t: 'contacts'; seq: number; rows: ContactRow[] };
export const CONTACT_LIMIT = 24;

export function readContacts(seq: unknown, rows: unknown): ContactFrame | undefined {
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1 || !Array.isArray(rows) ||
    !rows.length || rows.length > CONTACT_LIMIT) return;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 8 || !row.every(Number.isFinite)) return;
    const [kind, id, x, z, yaw, vx, vz, spin] = row;
    if (![0, 2, 3, 4].includes(kind) || !Number.isSafeInteger(id) || Math.hypot(x, z) > 10000 ||
      Math.hypot(vx, vz) > 125 || Math.abs(spin) > 15 || Math.abs(yaw) > 10000) return;
  }
  return { t: 'contacts', seq, rows };
}

export function contactSender() {
  const queue = new Map<string, { row: ContactRow; at: number }>();
  const recent = new Map<string, { row: ContactRow; at: number; seq: number }>();
  let seq = 0, next = 0;
  return {
    record(row: ContactRow, at = performance.now()) {
      const key = row[0] + '/' + row[1];
      const rounded = row.map(n => Math.round(n * 1000) / 1000) as ContactRow;
      if ((queue.size < 96 || queue.has(key)) && readContacts(1, [rounded])) queue.set(key, { row: rounded, at });
    },
    pending(ack: number, now: number) {
      const rows = new Map<string, ContactRow>();
      for (const [key, item] of recent) if (item.seq > ack && now - item.at <= 350) rows.set(key, item.row);
      for (const [key, item] of queue) if (now - item.at <= 350) rows.set(key, item.row);
      return [...rows.values()];
    },
    clear() { queue.clear(); recent.clear(); next = 0; },
    flush(now: number, send: (frame: ContactFrame) => boolean) {
      if (now < next || !queue.size) return;
      for (const [key, value] of queue) if (now - value.at > 350) queue.delete(key);
      const entries = [...queue].slice(0, CONTACT_LIMIT);
      const packet = readContacts(++seq, entries.map(([, value]) => value.row));
      if (packet && !send(packet)) return;
      for (const [key, item] of recent) if (now - item.at > 350) recent.delete(key);
      for (const [key, item] of entries) {
        recent.set(key, { ...item, seq });
        queue.delete(key);
      }
      next = now + 60;
    },
  };
}
