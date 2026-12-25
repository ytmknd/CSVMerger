/* CSVの読み込み・結合・書き出しを行う純粋関数群（DOMには触れない）。
 * ブラウザでは window.CsvCore、Node では require() で利用する。 */
(function (root) {
  'use strict';

  const MAX_ROWS = 2000000;

  // ---- 文字コード -------------------------------------------------------

  function detectEncoding(bytes) {
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return 'utf-8';
    } catch {
      return 'shift_jis';
    }
  }

  // BOM は TextDecoder が取り除く
  function decode(bytes, encoding) {
    return new TextDecoder(encoding).decode(bytes);
  }

  let sjisTable = null;
  function getSjisTable() {
    if (sjisTable) return sjisTable;
    const decoder = new TextDecoder('shift_jis');
    const table = new Map();
    const add = (bytes) => {
      const s = decoder.decode(new Uint8Array(bytes));
      // 1文字に復号できたものだけを、先に現れたコードを優先して登録する
      if (s.length === 1 && s !== '\ufffd' && !table.has(s)) table.set(s, bytes);
    };
    for (let b = 0; b < 0x80; b++) add([b]);
    for (let b = 0xa1; b <= 0xdf; b++) add([b]);
    for (let hi = 0x81; hi <= 0xfc; hi++) {
      if (hi >= 0xa0 && hi <= 0xdf) continue;
      if (hi === 0xed || hi === 0xee) continue; // NEC選定IBM拡張はWindowsでは0xFA以降を使う
      for (let lo = 0x40; lo <= 0xfc; lo++) if (lo !== 0x7f) add([hi, lo]);
    }
    // 見た目が同じでコードだけが違う文字（Macなどで作られたデータに多い）
    const aliases = { '\u301c': '\uff5e', '\u2212': '\uff0d', '\u2016': '\u2225', '\u2014': '\u2015',
      '\u00a2': '\uffe0', '\u00a3': '\uffe1', '\u00ac': '\uffe2' };
    for (const [from, to] of Object.entries(aliases)) {
      if (!table.has(from) && table.has(to)) table.set(from, table.get(to));
    }
    sjisTable = table;
    return table;
  }

  // 変換できない文字は「〓」に置き換え、unmappable（文字 → 件数）で知らせる
  function encodeShiftJis(text) {
    const table = getSjisTable();
    const geta = table.get('〓');
    const out = new Uint8Array(text.length * 2);
    const unmappable = new Map();
    let n = 0;
    for (const ch of text) {
      let bytes = table.get(ch);
      if (!bytes) {
        unmappable.set(ch, (unmappable.get(ch) || 0) + 1);
        bytes = geta;
      }
      for (const b of bytes) out[n++] = b;
    }
    return { bytes: out.slice(0, n), unmappable };
  }

  function encodeUtf8Bom(text) {
    return new TextEncoder().encode('\ufeff' + text);
  }

  // ---- 解析と書き出し ---------------------------------------------------

  function detectDelimiter(text) {
    const counts = { ',': 0, '\t': 0, ';': 0 };
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') quoted = !quoted;
      else if (!quoted && (c === '\n' || c === '\r')) {
        if (counts[','] || counts['\t'] || counts[';']) break;
      } else if (!quoted && c in counts) counts[c]++;
    }
    // 最も多いものを採用し、同数ならカンマを優先する
    return Object.keys(counts).reduce((a, b) => (counts[b] > counts[a] ? b : a));
  }

  // 値はすべて文字列のまま扱う（先頭のゼロなどを失わないため）。空行は読み飛ばす。
  function parseCsv(text, delimiter = ',') {
    const rows = [];
    const len = text.length;
    let row = [];
    let i = 0;
    let unclosedQuote = false;

    while (i < len) {
      let value = '';
      let wasQuoted = false;
      if (text[i] === '"') {
        wasQuoted = true;
        i++;
        for (;;) {
          const q = text.indexOf('"', i);
          if (q === -1) {
            value += text.slice(i);
            i = len;
            unclosedQuote = true;
            break;
          }
          value += text.slice(i, q);
          i = q + 1;
          if (text[i] !== '"') break;
          value += '"';
          i++;
        }
      }
      const start = i;
      while (i < len && text[i] !== delimiter && text[i] !== '\n' && text[i] !== '\r') i++;
      value += text.slice(start, i);
      row.push(value);

      if (i < len && text[i] === delimiter) {
        i++;
        if (i < len) continue;
        row.push(''); // 区切り文字でファイルが終わっている
      } else if (text[i] === '\r' && text[i + 1] === '\n') i += 2;
      else i++;

      if (row.length > 1 || row[0] !== '' || wasQuoted) rows.push(row);
      row = [];
    }
    return { rows, unclosedQuote };
  }

  // 解析結果を、全行の列数がそろった表に整える
  function toTable(name, parsedRows, hasHeader) {
    const warnings = [];
    const header = hasHeader ? (parsedRows[0] || []).map((h) => h.trim()) : [];
    const body = hasHeader ? parsedRows.slice(1) : parsedRows;
    let width = header.length;
    let short = 0;
    let long = 0;
    for (const r of body) {
      let used = r.length;
      if (hasHeader) while (used > header.length && r[used - 1] === '') used--;
      if (used > width) width = used;
      if (hasHeader && used > header.length) long++;
    }
    const headers = header.slice();
    while (headers.length < width) headers.push('列' + (headers.length + 1));
    const rows = body.map((r) => {
      if (r.length < (hasHeader ? header.length : width)) short++;
      const copy = r.slice(0, width);
      while (copy.length < width) copy.push('');
      return copy;
    });
    if (short) warnings.push(`列が足りない行が${short}行あります（空欄で補いました）`);
    if (long) warnings.push(`見出しより列が多い行が${long}行あります（見出しのない列を「列N」として追加しました）`);
    return { name, headers, rows, warnings };
  }

  function stringifyCsv(headers, rows) {
    const cell = (v) => (/[",\r\n]|^\s|\s$/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
    const line = (r) => (r.length === 1 && r[0] === '' ? '""' : r.map(cell).join(','));
    const lines = headers ? [line(headers)] : [];
    for (const r of rows) lines.push(line(r));
    return lines.length ? lines.join('\r\n') + '\r\n' : '';
  }

  // ---- 結合 -------------------------------------------------------------

  function uniqueName(name, taken) {
    let candidate = name;
    for (let n = 2; taken.has(candidate); n++) candidate = `${name}_${n}`;
    return candidate;
  }

  function checkSize(n) {
    if (n > MAX_ROWS) {
      throw new Error(`結果が${MAX_ROWS.toLocaleString()}行を超えるため中止しました。キー列の選び方を確認してください。`);
    }
  }

  // 縦に結合する。同じ列名どうしを対応付け、片方にしかない列は空欄で補う。
  function appendTables(tables, { addSource = false, dedupe = false } = {}) {
    const headers = [];
    const index = new Map();
    const warnings = [];

    const maps = tables.map((t) => {
      const seen = new Map();
      return t.headers.map((h) => {
        // 同じファイル内に同名の列があってもデータを失わないよう、出現順も含めて識別する
        const nth = (seen.get(h) || 0) + 1;
        seen.set(h, nth);
        const id = JSON.stringify([h, nth]);
        if (!index.has(id)) {
          index.set(id, headers.length);
          headers.push(h);
        }
        return index.get(id);
      });
    });
    tables.forEach((t, i) => {
      const has = new Set(maps[i]);
      const missing = headers.filter((_, c) => !has.has(c));
      if (missing.length) warnings.push(`「${t.name}」にない列を空欄にしました: ${missing.map((h) => h || '（無名）').join('、')}`);
    });

    const rows = [];
    const seenRows = new Set();
    let removed = 0;
    tables.forEach((t, i) => {
      const map = maps[i];
      for (const r of t.rows) {
        const out = new Array(headers.length).fill('');
        for (let c = 0; c < map.length; c++) out[map[c]] = r[c];
        if (dedupe) {
          const id = JSON.stringify(out);
          if (seenRows.has(id)) {
            removed++;
            continue;
          }
          seenRows.add(id);
        }
        if (addSource) out.push(t.name);
        rows.push(out);
      }
    });
    checkSize(rows.length);
    if (dedupe) warnings.push(`重複していた${removed}行を削除しました`);
    if (addSource) headers.push(uniqueName('元ファイル名', new Set(headers)));
    return { headers, rows, warnings };
  }

  // キー列の値が一致する行を横に結合する。3つ以上は先頭から順に結合する。
  // type: 'left' | 'inner' | 'full'
  function joinTables(tables, keys, { type = 'left', trimKeys = true } = {}) {
    const norm = (v) => (trimKeys ? v.trim() : v);
    const warnings = [];
    const k0 = keys[0];
    let headers = tables[0].headers.slice();
    let rows = tables[0].rows;

    const emptyFirst = rows.filter((r) => norm(r[k0]) === '').length;
    if (emptyFirst) warnings.push(`「${tables[0].name}」にキーが空の行が${emptyFirst}行あります（どの行とも一致しません）`);

    for (let i = 1; i < tables.length; i++) {
      const t = tables[i];
      const key = keys[i];
      const rest = t.headers.map((_, c) => c).filter((c) => c !== key);
      const base = t.name.replace(/\.[^.]+$/, '');

      const taken = new Set(headers);
      const added = [];
      for (const c of rest) {
        const h = t.headers[c];
        const name = taken.has(h) ? uniqueName(`${h}_${base}`, taken) : h;
        taken.add(name);
        added.push(name);
      }

      const lookup = new Map();
      let empty = 0;
      t.rows.forEach((r, n) => {
        const k = norm(r[key]);
        if (k === '') empty++;
        else if (lookup.has(k)) lookup.get(k).push(n);
        else lookup.set(k, [n]);
      });
      let duplicated = 0;
      for (const list of lookup.values()) if (list.length > 1) duplicated++;

      const out = [];
      const matchedKeys = new Set();
      const blanks = rest.map(() => '');
      let unmatchedLeft = 0;
      for (const r of rows) {
        const k = norm(r[k0]);
        const hits = lookup.get(k);
        if (hits) {
          matchedKeys.add(k);
          checkSize(out.length + hits.length);
          for (const n of hits) out.push(r.concat(rest.map((c) => t.rows[n][c])));
        } else {
          unmatchedLeft++;
          if (type !== 'inner') out.push(r.concat(blanks));
        }
      }
      let unmatchedRight = 0;
      for (const r of t.rows) {
        if (matchedKeys.has(norm(r[key]))) continue;
        unmatchedRight++;
        if (type === 'full') {
          const left = new Array(headers.length).fill('');
          left[k0] = r[key];
          out.push(left.concat(rest.map((c) => r[c])));
        }
      }
      checkSize(out.length);

      if (duplicated) warnings.push(`「${t.name}」に重複したキーが${duplicated}種類あります（一致する組み合わせをすべて出力するため、行が増えることがあります）`);
      if (empty) warnings.push(`「${t.name}」にキーが空の行が${empty}行あります（どの行とも一致しません）`);
      if (unmatchedLeft) warnings.push(`「${t.name}」に一致するキーがない行: ${unmatchedLeft}行（${type === 'inner' ? '除外しました' : '空欄で補いました'}）`);
      if (unmatchedRight) warnings.push(`「${t.name}」側だけにある行: ${unmatchedRight}行（${type === 'full' ? '末尾に追加しました' : '除外しました'}）`);

      headers = headers.concat(added);
      rows = out;
    }
    return { headers, rows, warnings };
  }

  const api = { detectEncoding, decode, encodeShiftJis, encodeUtf8Bom, detectDelimiter,
    parseCsv, toTable, stringifyCsv, appendTables, joinTables };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CsvCore = api;
})(globalThis);
