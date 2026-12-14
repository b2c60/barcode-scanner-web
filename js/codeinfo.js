// 條碼內容解析：Dell PPID、商品條碼 (GTIN)、SN / PN / Lot。
// 由 iOS 版 CodeInfo.swift、PPID.swift 移植，規則保持一致。

/** 條碼類型顯示名稱（BarcodeDetector format → 畫面上的名稱） */
export const KIND_NAMES = {
  qr_code: 'QR code',
  micro_qr_code: 'QR code',
  data_matrix: 'Data Matrix',
  pdf417: 'PDF417',
  code_128: 'Code 128',
  code_39: 'Code 39',
  code_93: 'Code 93',
  ean_13: 'EAN-13',
  ean_8: 'EAN-8',
  upc_a: 'UPC-A',
  upc_e: 'UPC-E',
  itf: 'Interleaved 2 of 5',
};

/** 料件類別（下拉選單選項） */
export const CATEGORIES = [
  'CPU', 'SSD', 'RAM', 'HSK', 'FAN', 'Riser', 'BP', 'Chassis', 'PSU', 'cable', 'Mechanical part', 'HPM', 'PERC', 'SCM',
];

export const SCAN_FORMATS = [
  'qr_code', 'data_matrix', 'pdf417', 'code_128', 'code_39', 'code_93',
  'ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf',
];

export const LINEAR_FORMATS = ['code_128', 'code_39', 'code_93', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf'];
export const MATRIX_FORMATS = ['data_matrix', 'qr_code', 'pdf417'];

export function kindName(format, value = '') {
  if (format === 'itf' && /^\d{14}$/.test(value)) return 'ITF-14';
  return KIND_NAMES[format] || format;
}

const RETAIL_KINDS = ['EAN-13', 'EAN-8', 'UPC-A', 'UPC-E'];

// ---------- Dell PPID ----------

/**
 * Dell PPID，23 碼：國家(2) 料號(6) 供應商代碼(5) 日期碼(3) 流水號(4) 版本(3)
 * 例：CN-0N4JJ5-FCT00-44H-0009-A00（條碼內可能有或沒有破折號）
 */
export function parsePPID(raw) {
  const s = String(raw).trim().replace(/-/g, '').toUpperCase();
  if (s.length !== 23 || !/^[A-Z0-9]+$/.test(s) || !/^[A-Z]{2}/.test(s)) return null;
  const p = {
    country: s.slice(0, 2),
    partNumber: s.slice(2, 8),
    supplier: s.slice(8, 13),
    dateCode: s.slice(13, 16),
    serial: s.slice(16, 20),
    revision: s.slice(20, 23),
  };
  p.formatted = [p.country, p.partNumber, p.supplier, p.dateCode, p.serial, p.revision].join('-');
  p.dateDescription = ppidDate(p.dateCode);
  return p;
}

function base36(ch) {
  if (/[0-9]/.test(ch)) return Number(ch);
  if (/[A-Z]/.test(ch)) return ch.charCodeAt(0) - 55;
  return null;
}

/** 日期碼：年(西元末碼) 月(1-9, A-C) 日(1-9, A-V)，僅供參考 */
function ppidDate(code) {
  if (code.length !== 3 || !/[0-9]/.test(code[0])) return null;
  const m = base36(code[1]);
  const d = base36(code[2]);
  if (m == null || m < 1 || m > 12 || d == null || d < 1 || d > 31) return null;
  return `年份末碼 ${code[0]}，${m} 月 ${d} 日`;
}

// ---------- GTIN ----------

/** 8、12、13 碼純數字，且 GS1 檢查碼正確 */
export function isValidGTIN(s) {
  if (![8, 12, 13].includes(s.length) || !/^\d+$/.test(s)) return false;
  const d = [...s].map(Number);
  const check = d.pop();
  let sum = 0;
  d.reverse().forEach((n, i) => { sum += i % 2 === 0 ? n * 3 : n; });
  return (10 - (sum % 10)) % 10 === check;
}

const GS1_TABLE = [
  [0, 139, '美國／加拿大'], [300, 379, '法國'], [400, 440, '德國'], [450, 459, '日本'],
  [460, 469, '俄羅斯'], [471, 471, '台灣'], [480, 480, '菲律賓'], [489, 489, '香港'],
  [490, 499, '日本'], [500, 509, '英國'], [690, 699, '中國'], [880, 880, '韓國'],
  [885, 885, '泰國'], [888, 888, '新加坡'], [893, 893, '越南'], [899, 899, '印尼'],
  [930, 939, '澳洲'], [955, 955, '馬來西亞'],
];

/** GS1 前綴代表「條碼註冊的國家」，不一定是產地 */
export function gs1Country(s) {
  const code = s.length === 12 ? '0' + s : s; // UPC-A 視為 0 開頭的 EAN-13
  if (code.length !== 13) return null;
  const p = Number(code.slice(0, 3));
  const hit = GS1_TABLE.find(([a, b]) => p >= a && p <= b);
  return hit ? `${code.slice(0, 3)}（${hit[2]}）` : null;
}

// ---------- SN / PN ----------

/** ANSI MH10.8.2 / ISO 15434：[)>␞06␝P料號␝S序號␝1T批號… */
function parseMH10(s, info) {
  if (!s.startsWith('[)>')) return false;
  for (const f of s.split(/[\x1D\x1E\x04]/)) {
    if (f.startsWith('1T')) info.lot = f.slice(2);
    else if (f.startsWith('1P')) info.pn = info.pn ?? f.slice(2);
    else if (f.startsWith('1S')) info.sn = f.slice(2);
    else if (f.startsWith('S') && f.length > 1) info.sn = info.sn ?? f.slice(1);
    else if (f.startsWith('P') && f.length > 1) info.pn = info.pn ?? f.slice(1);
  }
  return info.sn != null || info.pn != null;
}

/**
 * 以括號標示欄位的格式（例：SK hynix 記憶體 Data Matrix）：
 * (L)96GB 2Rx4 PC5-5600B-RA0-1010-XT(S)80AD0123319776A1AF(P)HMCGM4MGBRB244N
 * S=序號、P=料號、L=規格
 */
function parseParen(s, info) {
  if (!/^\([A-Z0-9]{1,3}\)/.test(s)) return false;
  const re = /\(([A-Z0-9]{1,3})\)([^(]*)/g;
  let m;
  while ((m = re.exec(s))) {
    const v = m[2].trim();
    if (!v) continue;
    if (m[1] === 'S') info.sn = v;
    else if (m[1] === 'P') info.pn = v;
    else if (m[1] === 'L') info.spec = v;
  }
  return info.sn != null || info.pn != null;
}

/** 文字中帶有「SN:xxx」「PN:xxx」「S/N xxx」「P/N xxx」 */
function parseKeyValues(s, info) {
  const find = (keys) => {
    const re = new RegExp(`(?:^|[^A-Z0-9])(?:${keys})\\s*[:：#]\\s*([A-Z0-9][A-Z0-9-]*)`, 'i');
    const m = s.match(re);
    return m ? m[1] : undefined;
  };
  info.sn = find('SN|S/N|SERIAL(?:\\s*NO\\.?)?');
  info.pn = find('PN|P/N|PART(?:\\s*NO\\.?)?');
}

/** 整段就是「SN2407010535」這種以 SN 開頭的序號：保留前綴、去掉空白 */
function parsePrefixed(s, info) {
  const compact = s.replace(/\s+/g, '').toUpperCase();
  if (compact.startsWith('SN') && compact.length > 4 && /^[A-Z0-9]+$/.test(compact.slice(2))) {
    info.sn = compact;
  }
}

/**
 * 解析條碼內容。kind 為顯示名稱（例如 'EAN-13'）；有給時只有 EAN/UPC 類型才判斷為商品條碼。
 * 回傳 { ppid, gtin, sn, pn, lot }
 */
export function codeInfo(raw, kind) {
  const value = String(raw).trim();
  const info = {};
  const ppid = parsePPID(value);
  if (ppid) { info.ppid = ppid; return info; }
  const mayBeRetail = !kind || RETAIL_KINDS.includes(kind);
  if (mayBeRetail && isValidGTIN(value)) { info.gtin = value; return info; }
  if (parseMH10(value, info)) return info;
  if (parseParen(value, info)) return info;
  parseKeyValues(value, info);
  if (info.sn == null && info.pn == null) parsePrefixed(value, info);
  return info;
}

export function hasFields(info) {
  return !!(info.ppid || info.sn || info.pn || info.lot || info.gtin || info.spec);
}

/** 依顯示順序排好的 [名稱, 值] */
export function fields(info) {
  const p = info.ppid;
  if (p) {
    return [
      ['PPID', p.formatted], ['DP/N', p.partNumber], ['國家', p.country], ['供應商', p.supplier],
      ['日期碼', p.dateCode + (p.dateDescription ? `（${p.dateDescription}）` : '')],
      ['流水號', p.serial], ['版本', p.revision],
    ];
  }
  if (info.gtin) {
    const f = [['商品條碼', info.gtin]];
    const c = gs1Country(info.gtin);
    if (c) f.push(['GS1 國碼', c]);
    f.push(['檢查碼', '正確']);
    return f;
  }
  const f = [];
  if (info.sn) f.push(['SN', info.sn]);
  if (info.pn) f.push(['PN', info.pn]);
  if (info.lot) f.push(['Lot', info.lot]);
  if (info.spec) f.push(['規格', info.spec]);
  return f;
}

/** 清單、LINE 用的一行摘要 */
export function summary(info) {
  if (info.ppid) return info.ppid.formatted;
  if (info.gtin) return `商品條碼 ${info.gtin}`;
  const parts = [];
  if (info.sn) parts.push(info.sn.toUpperCase().startsWith('SN') ? info.sn : `SN:${info.sn}`);
  if (info.pn) parts.push(`PN:${info.pn}`);
  return parts.length ? parts.join('｜') : null;
}

/** 顯示用：把控制字元（GS 等）換成可見符號 */
export function visible(s) {
  return String(s).replace(/\x1D/g, '␝').replace(/\x1E/g, '␞').replace(/\x04/g, '␄');
}

// ---------- 訊息與 CSV ----------

function pad(n) { return String(n).padStart(2, '0'); }
export function fmtDate(d, withSec = false) {
  const t = new Date(d);
  const base = `${t.getFullYear()}/${pad(t.getMonth() + 1)}/${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
  return withSec ? `${base}:${pad(t.getSeconds())}` : base;
}

/** 單筆 LINE 訊息 */
export function messageForOne(value, kind, category = '') {
  const info = codeInfo(value, kind);
  const head = category ? `[${category}] ` : '';
  if (!hasFields(info)) return head ? `${head}${visible(value)}` : visible(value);
  const lines = [`${head}[${kind}]`, ...fields(info).map(([k, v]) => `${k}: ${v}`)];
  if (!info.ppid && !info.gtin) lines.push(`內容: ${visible(value)}`);
  return lines.join('\n');
}

/** 多筆 LINE 訊息（records 為新到舊，輸出依掃描先後） */
export function messageForMany(records, now = new Date()) {
  const out = [`條碼掃描 共 ${records.length} 筆（${fmtDate(now)}）`];
  [...records].reverse().forEach((r, i) => {
    const info = codeInfo(r.value, r.kind);
    const cat = r.category ? `[${r.category}] ` : '';
    if (info.ppid) {
      const p = info.ppid;
      out.push(`${i + 1}. ${cat}${p.formatted}\n   DP/N ${p.partNumber}｜日期碼 ${p.dateCode}｜版本 ${p.revision}`);
    } else {
      out.push(`${i + 1}. ${cat}${summary(info) ?? visible(r.value)}`);
    }
  });
  return out.join('\n');
}

function csvEscape(s) {
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV 內容（不含 BOM），依掃描先後順序 */
export function toCSV(records) {
  const lines = ['時間,料件類別,類型,內容,SN,PN,商品條碼,PPID,國家,DP/N,供應商,日期碼,流水號,版本'];
  for (const r of [...records].reverse()) {
    const info = codeInfo(r.value, r.kind);
    const p = info.ppid;
    const t = new Date(r.date);
    const time = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
    const cols = [time, r.category ?? '', r.kind, visible(r.value), info.sn ?? '', info.pn ?? '', info.gtin ?? '',
      p?.formatted ?? '', p?.country ?? '', p?.partNumber ?? '', p?.supplier ?? '',
      p?.dateCode ?? '', p?.serial ?? '', p?.revision ?? ''];
    lines.push(cols.map(csvEscape).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}
