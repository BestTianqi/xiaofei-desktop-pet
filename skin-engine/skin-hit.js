'use strict';

const skinHit = {
  size: 96,
  danceCell: 48,
  danceStep: 30,
  get danceWidth() { return this.danceCell + 3 * this.danceStep; },

  danceMask(encoded) {
    const source = this.decode(encoded);
    const rows = [];
    for (let y = 0; y < this.danceCell; y++) {
      const pixels = new Uint8Array(this.danceWidth + 1);
      for (let slot = 0; slot < 4; slot++) {
        const left = (slot % 2) * this.danceCell;
        const runs = source.rows[y + Math.floor(slot / 2) * this.danceCell];
        for (let i = 0; i < runs.length; i += 2) {
          const a = Math.max(left, runs[i]), b = Math.min(left + this.danceCell, runs[i+1]);
          if (a < b) pixels.fill(1, slot * this.danceStep + a-left, slot * this.danceStep + b-left);
        }
      }
      const runs = [];
      for (let x = 0; x < pixels.length; x++) if (pixels[x] !== (pixels[x-1] || 0)) runs.push(x);
      rows.push(runs);
    }
    return { rows, top: rows.findIndex(row => row.length), bottom: rows.findLastIndex(row => row.length) + 1 };
  },

  isQuartet(motion) {
    return motion === 'follow' || motion === 'follow-chorus';
  },

  // Each record is a repetition count, the number of run endpoints, and the endpoints.
  // Frames with long straight costume edges share the same row object in memory.
  decode(encoded) {
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const rows = [];
    for (let p = 0; p < bytes.length;) {
      const repeats = bytes[p++];
      const count = bytes[p++];
      const runs = bytes.subarray(p, p + count);
      p += count;
      for (let y = 0; y < repeats; y++) rows.push(runs);
    }
    const top = rows.findIndex(row => row.length > 0);
    let bottom = rows.length;
    while (bottom > 0 && !rows[bottom - 1].length) bottom--;
    return { rows, top, bottom };
  },

  path(mask) {
    const parts = [];
    for (let y = 0; y < mask.rows.length;) {
      const runs = mask.rows[y];
      let end = y + 1;
      while (mask.rows[end] === runs) end++;
      for (let i = 0; i < runs.length; i += 2) {
        parts.push('M' + runs[i] + ' ' + y + 'H' + runs[i + 1] + 'V' + end + 'H' + runs[i] + 'Z');
      }
      y = end;
    }
    return parts.join('');
  },

  contains(mask, matrix, x, y, headOnly = false) {
    if (!mask || !matrix) return false;
    const [a, b, c, d, e, f] = matrix;
    const det = a * d - b * c;
    if (!det) return false;
    const column = Math.floor((d * (x - e) - c * (y - f)) / det);
    const row = Math.floor((a * (y - f) - b * (x - e)) / det);
    if (headOnly && row >= mask.top + (mask.bottom - mask.top) * .43) return false;
    const runs = mask.rows[row];
    if (!runs) return false;
    for (let i = 0; i < runs.length; i += 2) {
      if (column < runs[i]) return false;
      if (column < runs[i + 1]) return true;
    }
    return false;
  },
};

if (typeof module !== 'undefined') {
  const catalog = require('./skin-catalog.json');
  skinHit.encoded = function (key, motion) {
    if (!Object.hasOwn(catalog, key) || !catalog[key].motions?.includes(motion)) return null;
    const folder = skinHit.isQuartet(motion) ? 'quartet' : key;
    return require('./fei-motion/' + folder + '/' + motion + '.json');
  };
  module.exports = skinHit;
}
