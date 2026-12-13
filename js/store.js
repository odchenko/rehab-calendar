// Small localStorage wrapper. Everything stays on this device.
const K = 'rehabcal.';
const get = (k, d) => { try { const v = localStorage.getItem(K + k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const set = (k, v) => localStorage.setItem(K + k, JSON.stringify(v));
export const store = {
  get, set,
  remember(listKey, values, max = 60) {
    const cur = get(listKey, []);
    for (const v of values) { const t = (v || '').trim(); if (t.length > 2 && !cur.includes(t)) cur.unshift(t); }
    set(listKey, cur.slice(0, max));
  },
};
