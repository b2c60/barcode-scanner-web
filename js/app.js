import { BarcodeDetector, prepareZXingModule } from '../vendor/ponyfill.js';
import {
  SCAN_FORMATS, LINEAR_FORMATS, MATRIX_FORMATS, CATEGORIES, kindName, codeInfo, hasFields, fields, summary, visible,
  messageForOne, messageForMany, toCSV,
} from './codeinfo.js';

// ---------- 解碼器（zxing-cpp WebAssembly，所有瀏覽器行為一致） ----------

const WASM_URL = new URL('../vendor/zxing_reader.wasm', import.meta.url).href;
let zxingReady = null;
function loadDecoder() {
  if (!zxingReady) {
    zxingReady = prepareZXingModule({
      overrides: {
        locateFile: (path, prefix) => (path.endsWith('.wasm') ? WASM_URL : prefix + path),
      },
      fireImmediately: true,
    });
  }
  return zxingReady;
}
// 先指定 .wasm 位置（自己網站上的檔案），再建立 detector，避免去外部 CDN 下載
loadDecoder().catch(() => {});
// 掃描模式：全部 / 一維條碼 / 2D（Data Matrix、QR、PDF417）
const MODES = {
  all: { label: '全部', formats: SCAN_FORMATS },
  '1d': { label: '一維條碼', formats: LINEAR_FORMATS },
  '2d': { label: '2D（Data Matrix / QR）', formats: MATRIX_FORMATS },
};
const detectors = Object.fromEntries(Object.entries(MODES).map(([k, m]) => [k, new BarcodeDetector({ formats: m.formats })]));
const MODE_KEY = 'qrscanner.mode';
let mode = MODES[localStorage.getItem(MODE_KEY)] ? localStorage.getItem(MODE_KEY) : 'all';

// ---------- DOM ----------

const $ = (id) => document.getElementById(id);
const el = {
  home: $('home'), homeMsg: $('homeMsg'), btnStart: $('btnStart'),
  scanner: $('scanner'), video: $('video'), scanBox: $('scanBox'), focusMark: $('focusMark'),
  camStatus: $('camStatus'), camSelect: $('camSelect'), btnTorch: $('btnTorch'),
  modeBar: $('modeBar'), boxLabel: $('boxLabel'), zoomWrap: $('zoomWrap'), zoom: $('zoom'), zoomVal: $('zoomVal'), camInfo: $('camInfo'), btnStop: $('btnStop'),
  tip: $('tip'), resultCard: $('resultCard'), resKind: $('resKind'), resCat: $('resCat'), resState: $('resState'),
  resFields: $('resFields'), resText: $('resText'), btnLine: $('btnLine'), btnOpenUrl: $('btnOpenUrl'),
  btnCopy: $('btnCopy'), btnShare: $('btnShare'), btnNext: $('btnNext'), btnRedo: $('btnRedo'),
  pickCard: $('pickCard'), pickList: $('pickList'), btnAddAll: $('btnAddAll'), btnRescan: $('btnRescan'),
  btnList: $('btnList'), count: $('count'),
  listView: $('listView'), btnBack: $('btnBack'), listEmpty: $('listEmpty'), records: $('records'),
  listActions: $('listActions'), btnLineAll: $('btnLineAll'), btnSave: $('btnSave'),
  btnShareFile: $('btnShareFile'), btnClear: $('btnClear'),
  saveDialog: $('saveDialog'), fileName: $('fileName'), toast: $('toast'),
};

// ---------- 暫存清單（localStorage，新到舊） ----------

const STORE_KEY = 'qrscanner.records.v1';
let records = [];
try { records = JSON.parse(localStorage.getItem(STORE_KEY) || '[]'); } catch { records = []; }

function persist() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(records)); } catch { toast('無法寫入暫存（瀏覽器儲存空間已滿或為私密瀏覽）'); }
  el.count.textContent = records.length;
}
/** 加入暫存；相同內容已存在時回傳 false */
function addRecord(value, kind, category = lastCategory()) {
  if (records.some((r) => r.value === value)) return false;
  records.unshift({ id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()), date: new Date().toISOString(), kind, value, category });
  persist();
  return true;
}

// ---------- 料件類別 ----------

const CAT_KEY = 'qrscanner.category';
/** 上次選的類別，新掃到的條碼預設套用（連續掃同一種料件時不用每次選） */
function lastCategory() { return localStorage.getItem(CAT_KEY) || ''; }

function fillCategorySelect(sel, value) {
  sel.innerHTML = '';
  const none = document.createElement('option');
  none.value = '';
  none.textContent = '未選擇';
  sel.appendChild(none);
  for (const c of CATEGORIES) {
    const o = document.createElement('option');
    o.value = c;
    o.textContent = c;
    sel.appendChild(o);
  }
  sel.value = value || '';
  sel.classList.toggle('unset', !value);
}

function setCategory(value, category) {
  const r = records.find((x) => x.value === value);
  if (r) { r.category = category; persist(); }
}
persist();

// ---------- 小工具 ----------

let toastTimer;
function toast(msg, ms = 2200) {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.hidden = true; }, ms);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast('已複製');
}

const canShareText = typeof navigator.share === 'function';
async function shareText(text) {
  if (!canShareText) { await copyText(text); return; }
  try { await navigator.share({ text }); } catch (e) { if (e.name !== 'AbortError') copyText(text); }
}

// LINE 單則訊息上限 5000 字，保留餘裕
const LINE_MAX = 4500;
function sendToLine(text) {
  if (text.length > LINE_MAX) {
    toast('內容超過 4500 字，改用分享。建議改存 CSV 傳檔案', 3500);
    shareText(text);
    return;
  }
  const url = 'https://line.me/R/share?text=' + encodeURIComponent(text);
  // 手機有裝 LINE 時會直接開啟 LINE 選聊天室；筆電會開 LINE 分享網頁
  const w = window.open(url, '_blank', 'noopener');
  if (!w) location.href = url;
}

function webURL(text) {
  const t = text.trim();
  if (!/^https?:\/\//i.test(t)) return null;
  try { return new URL(t).href; } catch { return null; }
}

// 掃到時的提示音（iOS 不支援震動，用聲音與白框變色代替）
let audioCtx;
function unlockAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { /* 無聲音也沒關係 */ }
}
function beep() {
  if (navigator.vibrate) navigator.vibrate(60);
  if (!audioCtx) return;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.frequency.value = 1760;
  g.gain.setValueAtTime(0.12, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.12);
  o.connect(g).connect(audioCtx.destination);
  o.start();
  o.stop(audioCtx.currentTime + 0.13);
}

// ---------- 起始畫面的環境檢查 ----------

const ua = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const inLine = /\bLine\//i.test(ua);
const inOtherApp = /FBAN|FBAV|Instagram|MicroMessenger/i.test(ua);

function showHomeMsg(html) {
  el.homeMsg.innerHTML = html;
  el.homeMsg.hidden = false;
}

function externalBrowserLink() {
  const u = new URL(location.href);
  u.searchParams.set('openExternalBrowser', '1');
  return u.href;
}

if (inLine) {
  showHomeMsg(`目前在 LINE 內建瀏覽器中，相機可能無法使用。\n<a href="${externalBrowserLink()}">改用 ${isIOS ? 'Safari' : '預設瀏覽器'} 開啟</a>`);
} else if (inOtherApp) {
  showHomeMsg('目前在 App 內建瀏覽器中，相機可能無法使用。\n請點右上角選單，選「在瀏覽器中開啟」。');
}
if (!window.isSecureContext) {
  showHomeMsg('此網頁不是透過 HTTPS 開啟，瀏覽器不允許使用相機。\n請改用 https:// 開頭的網址。');
} else if (!navigator.mediaDevices?.getUserMedia) {
  showHomeMsg('此瀏覽器不支援開啟相機，請改用 Safari、Chrome 或 Edge 最新版。');
}

// ---------- 相機 ----------

const CAM_KEY = 'qrscanner.camera';
const ZOOM_KEY = 'qrscanner.zoom';
/** 每個模式各自記住變焦 */
const zoomKey = () => `${ZOOM_KEY}.${mode}`;
let stream = null;
let track = null;
let wantCamera = false;
let scanning = false;
let torchOn = false;
let caps = {};

function setStatus(msg) {
  el.camStatus.textContent = msg || '';
  el.camStatus.hidden = !msg;
}

function permissionHelp() {
  if (isIOS) {
    return '相機權限被拒絕。\n請到 iPhone「設定」→「Safari」→「相機」改為「允許」，\n或點網址列左邊的「大小」圖示 →「網站設定」→「相機」→「允許」，再重新整理網頁。';
  }
  if (/Android/i.test(ua)) {
    return '相機權限被拒絕。\n請點網址列左側的圖示 →「權限」→「相機」→「允許」，再重新整理網頁。';
  }
  return '相機權限被拒絕。\n請點網址列左側的鎖頭（或相機）圖示，把「相機」改為「允許」，再重新整理網頁。';
}

function cameraErrorText(e) {
  switch (e?.name) {
    case 'NotAllowedError':
    case 'SecurityError': return permissionHelp();
    case 'NotFoundError':
    case 'OverconstrainedError': return '找不到可用的相機。';
    case 'NotReadableError':
    case 'AbortError': return '相機正被其他 App 或分頁使用，請關閉後再試。';
    default: return `相機無法啟動：${e?.message || e}`;
  }
}

async function openStream() {
  const saved = localStorage.getItem(CAM_KEY);
  // 解析度越高，一維條碼的細線越容易解出來
  const base = { width: { ideal: 2560 }, height: { ideal: 1440 } };
  const tries = [];
  if (saved) tries.push({ video: { ...base, deviceId: { exact: saved } }, audio: false });
  tries.push({ video: { ...base, facingMode: { ideal: 'environment' } }, audio: false });
  tries.push({ video: true, audio: false });
  let lastErr;
  for (const c of tries) {
    try {
      return await navigator.mediaDevices.getUserMedia(c);
    } catch (e) {
      lastErr = e;
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') throw e;
      if (c.video?.deviceId) localStorage.removeItem(CAM_KEY);
    }
  }
  throw lastErr;
}

async function startCamera() {
  wantCamera = true;
  el.home.hidden = true;
  el.scanner.hidden = false;
  setStatus('相機啟動中…');
  stopStream();
  try {
    await loadDecoder();
  } catch (e) {
    console.error('[QRScanner] decoder', e);
    zxingReady = null;
    setStatus('條碼解碼器載入失敗，請確認網路後重新整理網頁。');
    return;
  }
  try {
    const s = await openStream();
    if (!wantCamera) { s.getTracks().forEach((t) => t.stop()); return; }
    stream = s;
    track = stream.getVideoTracks()[0];
    el.video.srcObject = stream;
    await el.video.play().catch(() => {});
    await waitForVideo();
    setStatus(null);
    await setupTrackFeatures();
    await fillCameraList();
    layoutBox();
    // 原本停在結果畫面或清單時，不要自動開始掃
    if (el.resultCard.hidden && el.pickCard.hidden && el.listView.hidden) resumeScan();
  } catch (e) {
    console.error('[QRScanner]', e);
    setStatus(cameraErrorText(e));
  }
}

function waitForVideo() {
  return new Promise((resolve) => {
    if (el.video.videoWidth) return resolve();
    el.video.addEventListener('loadedmetadata', () => resolve(), { once: true });
    setTimeout(resolve, 3000);
  });
}

function stopStream() {
  scanning = false;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  track = null;
  torchOn = false;
}

function closeCamera() {
  wantCamera = false;
  stopStream();
  el.video.srcObject = null;
  el.scanner.hidden = true;
  el.home.hidden = false;
  hideCards();
}

async function fillCameraList() {
  try {
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    const current = track?.getSettings().deviceId;
    el.camSelect.innerHTML = '';
    devices.forEach((d, i) => {
      const o = document.createElement('option');
      o.value = d.deviceId;
      o.textContent = d.label || `相機 ${i + 1}`;
      if (d.deviceId === current) o.selected = true;
      el.camSelect.appendChild(o);
    });
    el.camSelect.hidden = devices.length < 2;
  } catch { el.camSelect.hidden = true; }
}

async function setupTrackFeatures() {
  caps = track?.getCapabilities ? track.getCapabilities() : {};
  // 連續自動對焦（支援時）
  if (caps.focusMode?.includes('continuous')) {
    try { await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch { /* 忽略 */ }
  }
  // 手電筒
  el.btnTorch.hidden = !caps.torch;
  el.btnTorch.textContent = '手電筒';
  // 變焦
  if (caps.zoom && caps.zoom.max > caps.zoom.min) {
    el.zoom.min = caps.zoom.min;
    el.zoom.max = Math.min(caps.zoom.max, 8);
    el.zoom.step = caps.zoom.step || 0.1;
    const saved = Number(localStorage.getItem(zoomKey()));
    let z;
    if (saved && saved >= caps.zoom.min && saved <= caps.zoom.max) {
      z = saved;
    } else {
      z = defaultZoom();
    }
    el.zoom.value = z;
    if (z !== (track.getSettings().zoom || caps.zoom.min)) await applyZoom(z);
    updateZoomLabel();
    el.zoomWrap.hidden = false;
  } else {
    el.zoomWrap.hidden = true;
    updateZoomLabel();
  }
}

async function applyZoom(z) {
  try { await track.applyConstraints({ advanced: [{ zoom: Number(z) }] }); } catch { /* 忽略 */ }
  updateZoomLabel();
}

/**
 * iPhone 的「三鏡頭 / 雙廣角」相機在變焦 1 時是超廣角，畫面很廣、條碼很小，
 * 一維條碼的細線常常不到 2 個像素而解不出來。預設拉到主鏡頭約 1.5 倍
 * （iOS 靠近時仍會自動切到微距）。
 */
function defaultZoom() {
  const label = track?.label || '';
  const multiLens = /三鏡頭|雙廣角|雙鏡頭|Triple|Dual Wide|Dual/i.test(label);
  if (!multiLens) return track.getSettings().zoom || caps.zoom.min;
  const mainLens = caps.zoom.min < 1 ? 1 : 2; // 有些版本把超廣角標成 0.5
  return Math.min(caps.zoom.max, mainLens * 1.5);
}

function updateZoomLabel() {
  const s = track?.getSettings?.() || {};
  const z = Number(el.zoom.value);
  el.zoomVal.textContent = `${z.toFixed(1)}x`;
  el.camInfo.textContent = s.width && s.height ? `${Math.max(s.width, s.height)}×${Math.min(s.width, s.height)}` : '';
}

// ---------- 白框與偵測範圍 ----------

let boxRect = { x: 0, y: 0, w: 0, h: 0 };
function layoutBox() {
  const cw = el.scanner.clientWidth;
  const ch = el.scanner.clientHeight;
  const wide = cw > 900;
  let w;
  let h;
  if (mode === '2d') {
    // 正方形：小張 Data Matrix 可以靠近，旁邊的一維條碼不會被讀到
    w = h = Math.min(cw - 80, ch * 0.45, wide ? 360 : 300);
  } else {
    w = Math.min(Math.max(200, cw - 40), wide ? 820 : 720);
    // 一維條碼用扁長框，讓條碼橫向填滿
    h = mode === '1d' ? (wide ? 170 : 130) : (wide ? 280 : 220);
  }
  boxRect = { x: (cw - w) / 2, y: (ch - h) / 2, w, h };
  Object.assign(el.scanBox.style, { left: `${boxRect.x}px`, top: `${boxRect.y}px`, width: `${w}px`, height: `${h}px` });
  el.boxLabel.textContent = mode === 'all' ? '' : `只讀${MODES[mode].label}`;
  el.boxLabel.hidden = mode === 'all';
  Object.assign(el.boxLabel.style, { top: `${boxRect.y - 30}px` });
}

function renderModeBar() {
  for (const b of el.modeBar.querySelectorAll('button')) b.classList.toggle('on', b.dataset.mode === mode);
}

async function setMode(m) {
  if (!MODES[m] || m === mode) return;
  mode = m;
  localStorage.setItem(MODE_KEY, m);
  renderModeBar();
  layoutBox();
  collected = null;
  scanStarted = performance.now();
  if (el.resultCard.hidden && el.pickCard.hidden) el.tip.textContent = tipText();
  // 換成這個模式記住的變焦
  if (track && caps.zoom && !el.zoomWrap.hidden) {
    const saved = Number(localStorage.getItem(zoomKey()));
    const z = saved && saved >= caps.zoom.min && saved <= caps.zoom.max ? saved : defaultZoom();
    el.zoom.value = z;
    await applyZoom(z);
  }
}

function tipText() {
  if (mode === '1d') return '讓一維條碼橫向填滿白框';
  if (mode === '2d') return '將 Data Matrix / QR 放進方框內';
  return '將條碼放進白框內';
}
window.addEventListener('resize', layoutBox);

/** 白框（畫面座標，四邊各多留 8px 容錯）換算成影片像素座標 */
function boxInVideo() {
  const vw = el.video.videoWidth;
  const vh = el.video.videoHeight;
  const cw = el.video.clientWidth;
  const ch = el.video.clientHeight;
  if (!vw || !vh || !cw || !ch) return null;
  const scale = Math.max(cw / vw, ch / vh); // object-fit: cover
  const offX = (cw - vw * scale) / 2;
  const offY = (ch - vh * scale) / 2;
  const pad = 8;
  let x = (boxRect.x - pad - offX) / scale;
  let y = (boxRect.y - pad - offY) / scale;
  let w = (boxRect.w + pad * 2) / scale;
  let h = (boxRect.h + pad * 2) / scale;
  x = Math.max(0, x); y = Math.max(0, y);
  w = Math.min(vw - x, w); h = Math.min(vh - y, h);
  return { x, y, w, h };
}

// ---------- 掃描迴圈 ----------

const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const COLLECT_MS = 600; // 偵測到後再收集一下，把同一張標籤上的其他條碼一起抓到
let collected = null;
let collectUntil = 0;
let variantIdx = -1;
// up：放大倍數；bridge：補線的範圍（像素）
const VARIANTS_1D = [{ up: 1 }, { up: 2 }, { up: 1, bridge: 3 }, { up: 1, bridge: 4 }];
const VARIANTS_2D = [{ up: 1 }, { up: 2 }, { up: 1, bridge: 2 }];

/**
 * 補線：取 k×k 範圍內最暗的值（灰階最小值濾波）。
 * 熱感印表機的印字頭有壞點時，粗黑條中間會出現一條細白線，把一條粗線切成好幾條細線，
 * 解碼器就會讀錯（例如 SK hynix 記憶體上方 SN 條碼）。先把小於 k 像素的白縫補起來再解。
 * 對條碼方向沒有要求（水平、垂直都適用）。
 */
function bridgeGaps(img, k) {
  const { width: w, height: h, data } = img;
  const g = new Uint8ClampedArray(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8;
  const before = Math.floor(k / 2);
  const after = k - 1 - before;
  const tmp = new Uint8ClampedArray(w * h);
  // 水平
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let m = 255;
      const x0 = Math.max(0, x - before);
      const x1 = Math.min(w - 1, x + after);
      for (let t = x0; t <= x1; t++) if (g[row + t] < m) m = g[row + t];
      tmp[row + x] = m;
    }
  }
  // 垂直
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - before);
    const y1 = Math.min(h - 1, y + after);
    for (let x = 0; x < w; x++) {
      let m = 255;
      for (let t = y0; t <= y1; t++) { const p = tmp[t * w + x]; if (p < m) m = p; }
      const o = (y * w + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = m;
    }
  }
  return img;
}
let scanStarted = 0;

function resumeScan() {
  hideCards();
  // 從起始畫面拍照辨識過來時相機還沒開，這時再開相機
  if (!wantCamera) { startCamera(); return; }
  collected = null;
  scanStarted = performance.now();
  el.tip.textContent = tipText();
  if (scanning || !track) return;
  scanning = true;
  loop();
}

async function loop() {
  if (!scanning) return;
  const r = boxInVideo();
  if (r && r.w > 10 && r.h > 10) {
    // 輪流用不同方式處理畫面再解碼（一般、放大 2 倍、補線 3 / 4 像素）
    const variants = mode === '2d' ? VARIANTS_2D : VARIANTS_1D;
    variantIdx = (variantIdx + 1) % variants.length;
    const v = variants[variantIdx];
    const maxDim = v.up > 1 ? 2400 : 1600;
    const s = Math.min(v.up, maxDim / Math.max(r.w, r.h));
    if (v.up === 1 || s > 1.2) {
      canvas.width = Math.round(r.w * s);
      canvas.height = Math.round(r.h * s);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(el.video, r.x, r.y, r.w, r.h, 0, 0, canvas.width, canvas.height);
      try {
        const src = v.bridge ? bridgeGaps(ctx.getImageData(0, 0, canvas.width, canvas.height), v.bridge) : canvas;
        const codes = await detectors[mode].detect(src);
        if (codes.length) onDetected(codes);
      } catch (e) {
        console.warn('[QRScanner] detect', e);
      }
    }
  }
  // 掃了一陣子都沒讀到：提示放大或靠近
  if (!collected && scanStarted && performance.now() - scanStarted > 5000) {
    el.tip.textContent = '讀不到？一維條碼請拉大變焦或靠近一點，讓條碼橫向填滿白框';
  }
  if (collected && performance.now() >= collectUntil) {
    finishCollect();
    return;
  }
  if (scanning) setTimeout(loop, collected ? 40 : 90);
}

function onDetected(codes) {
  if (!collected) {
    collected = new Map();
    collectUntil = performance.now() + COLLECT_MS;
    el.scanBox.classList.add('hit');
  }
  for (const c of codes) {
    const value = c.rawValue;
    if (!value || collected.has(value)) continue;
    collected.set(value, { value, kind: kindName(c.format, value) });
  }
}

function finishCollect() {
  scanning = false;
  const list = [...collected.values()];
  collected = null;
  setTimeout(() => el.scanBox.classList.remove('hit'), 300);
  if (!list.length) { resumeScan(); return; }
  beep();
  if (list.length === 1) showResult(list[0]);
  else showPicker(list);
}

// ---------- 結果卡片 ----------

let current = null;

function hideCards() {
  el.resultCard.hidden = true;
  el.pickCard.hidden = true;
  el.tip.hidden = false;
}

function renderFields(dl, info) {
  dl.innerHTML = '';
  for (const [k, v] of fields(info)) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    dl.append(dt, dd);
  }
  dl.hidden = !hasFields(info);
}

function showResult(code) {
  current = code;
  const isNew = addRecord(code.value, code.kind);
  current.isNew = isNew;
  el.tip.hidden = true;
  el.pickCard.hidden = true;
  el.resKind.textContent = code.kind;
  const rec = records.find((r) => r.value === code.value);
  fillCategorySelect(el.resCat, rec?.category ?? lastCategory());
  el.resState.textContent = isNew ? '已加入暫存' : '已在暫存清單中';
  el.resState.className = 'state ' + (isNew ? 'new' : 'dup');
  renderFields(el.resFields, codeInfo(code.value, code.kind));
  el.resText.textContent = visible(code.value);
  el.btnOpenUrl.hidden = !webURL(code.value);
  el.btnShare.hidden = !canShareText;
  el.btnCopy.textContent = '複製';
  el.resultCard.hidden = false;
}

function showPicker(list) {
  el.tip.hidden = true;
  el.resultCard.hidden = true;
  el.pickList.innerHTML = '';
  for (const c of list) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    const info = codeInfo(c.value, c.kind);
    b.textContent = summary(info) || visible(c.value);
    const small = document.createElement('small');
    small.textContent = c.kind;
    b.appendChild(small);
    b.addEventListener('click', () => showResult(c));
    li.appendChild(b);
    el.pickList.appendChild(li);
  }
  el.btnAddAll.onclick = () => {
    const n = list.filter((c) => addRecord(c.value, c.kind)).length;
    toast(n ? `已加入 ${n} 筆` : '都已在暫存清單中');
    resumeScan();
  };
  el.pickCard.hidden = false;
}

// ---------- 暫存清單畫面 ----------

let lastCSV = null;

function renderList() {
  el.records.innerHTML = '';
  el.listEmpty.hidden = records.length > 0;
  el.listActions.hidden = records.length === 0 && !lastCSV;
  el.btnLineAll.hidden = records.length === 0;
  el.btnSave.disabled = records.length === 0;
  el.btnClear.hidden = records.length === 0;
  el.btnShareFile.hidden = !lastCSV;
  for (const r of records) {
    const info = codeInfo(r.value, r.kind);
    const li = document.createElement('li');
    const top = document.createElement('div');
    top.className = 'rec-top';
    const catSel = document.createElement('select');
    catSel.className = 'rec-cat';
    catSel.setAttribute('aria-label', '料件類別');
    fillCategorySelect(catSel, r.category);
    catSel.addEventListener('change', () => {
      catSel.classList.toggle('unset', !catSel.value);
      setCategory(r.value, catSel.value);
    });
    const meta = document.createElement('span');
    meta.textContent = `${r.kind} · ${new Date(r.date).toLocaleString('zh-TW', { hour12: false })}`;
    top.append(catSel, meta);
    const main = document.createElement('div');
    main.className = 'rec-main';
    main.textContent = summary(info) || visible(r.value);
    li.append(top, main);
    if (summary(info) && !info.ppid && !info.gtin && summary(info) !== visible(r.value)) {
      const raw = document.createElement('div');
      raw.className = 'rec-raw';
      raw.textContent = visible(r.value);
      li.appendChild(raw);
    }
    const act = document.createElement('div');
    act.className = 'rec-actions';
    const mk = (label, fn, cls) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      if (cls) b.className = cls;
      b.addEventListener('click', fn);
      act.appendChild(b);
    };
    mk('複製', () => copyText(r.value));
    mk('傳到 LINE', () => sendToLine(messageForOne(r.value, r.kind, r.category)));
    mk('刪除', () => {
      records = records.filter((x) => x.id !== r.id);
      persist();
      renderList();
    }, 'danger');
    li.appendChild(act);
    el.records.appendChild(li);
  }
}

function openList() {
  scanning = false;
  renderList();
  el.listView.hidden = false;
}
function closeList() {
  el.listView.hidden = true;
  if (wantCamera && el.resultCard.hidden && el.pickCard.hidden) resumeScan();
}

function defaultFileName() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `scan_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

function saveCSV(rawName, clear) {
  let name = rawName.trim().replace(/[/\\:?%*|"<>]/g, '_').replace(/\.csv$/i, '');
  if (!name) name = defaultFileName();
  const blob = new Blob(['﻿' + toCSV(records)], { type: 'text/csv;charset=utf-8' });
  const file = new File([blob], `${name}.csv`, { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  lastCSV = navigator.canShare?.({ files: [file] }) ? file : null;
  if (clear) { records = []; persist(); }
  renderList();
  toast(isIOS ? `已下載 ${file.name}（「檔案」App →「下載項目」）` : `已下載 ${file.name}`, 3500);
}

// ---------- 事件 ----------

el.btnStart.addEventListener('click', () => { unlockAudio(); startCamera(); });

// ---------- 拍照辨識 ----------

const photoEls = {
  input: $('photoInput'), busy: $('busy'), busyText: $('busyText'),
  dlg: $('manualDialog'), title: $('manualTitle'), img: $('manualImg'), msg: $('manualMsg'),
  ocrBox: $('ocrBox'), ocrStatus: $('ocrStatus'), ocrCands: $('ocrCands'), value: $('manualValue'),
};

function busy(text) {
  photoEls.busyText.textContent = text || '';
  photoEls.busy.hidden = !text;
}

function openPhoto() {
  unlockAudio();
  scanning = false;
  photoEls.input.value = '';
  photoEls.input.click();
}

async function loadPhoto(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  return { img, url };
}

/** 照片畫到 canvas（最長邊 maxDim），回傳 canvas */
function photoCanvas(img, maxDim) {
  const s = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * s);
  c.height = Math.round(img.naturalHeight * s);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/**
 * 用不同解析度與補線處理各解一次，把讀到的條碼合併。
 * 同一張標籤上常有好讀的（PN）和難讀的（印字頭壞點的 SN），所以不在第一次讀到就停。
 */
async function decodePhoto(img) {
  const det = detectors.all; // 照片一律解全部格式，標籤上有多個條碼時列出來選
  const steps = [
    { dim: 2000 }, { dim: 3200 },
    { dim: 2000, bridge: 3 }, { dim: 2000, bridge: 4 },
    { dim: 3200, bridge: 4 }, { dim: 3200, bridge: 5 }, { dim: 3200, bridge: 6 },
    { dim: 1200, bridge: 2 },
  ];
  const found = new Map();
  const t0 = performance.now();
  for (const st of steps) {
    if (performance.now() - t0 > 8000 && found.size) break; // 慢的手機最多等約 8 秒
    const c = photoCanvas(img, st.dim);
    let src = c;
    if (st.bridge) src = bridgeGaps(c.getContext('2d').getImageData(0, 0, c.width, c.height), st.bridge);
    try {
      for (const code of await det.detect(src)) if (code.rawValue && !found.has(code.rawValue)) found.set(code.rawValue, code);
    } catch (e) { console.warn('[QRScanner] photo detect', e); }
  }
  return [...found.values()];
}

async function handlePhoto(file) {
  if (!file) { if (wantCamera) resumeScan(); return; }
  busy('辨識照片中…');
  let photo;
  try {
    photo = await loadPhoto(file);
    const codes = await decodePhoto(photo.img);
    busy(null);
    if (codes.length) {
      // 顯示在掃描畫面的結果卡片上
      el.home.hidden = true;
      el.scanner.hidden = false;
      const map = new Map();
      for (const c of codes) if (c.rawValue && !map.has(c.rawValue)) map.set(c.rawValue, { value: c.rawValue, kind: kindName(c.format, c.rawValue) });
      const list = [...map.values()];
      beep();
      if (list.length === 1) showResult(list[0]); else showPicker(list);
      URL.revokeObjectURL(photo.url);
      return;
    }
    openManual(photo);
  } catch (e) {
    console.error('[QRScanner] photo', e);
    busy(null);
    toast('照片無法讀取，請再拍一次');
    if (photo) URL.revokeObjectURL(photo.url);
    if (wantCamera) resumeScan();
  }
}

// ---------- 手動輸入（可帶文字辨識建議） ----------

let manualPhotoUrl = null;
let ocrRun = 0;

function openManual(photo) {
  if (manualPhotoUrl) URL.revokeObjectURL(manualPhotoUrl);
  manualPhotoUrl = photo?.url || null;
  photoEls.value.value = '';
  photoEls.ocrCands.innerHTML = '';
  if (photo) {
    photoEls.title.textContent = '條碼讀不到';
    photoEls.msg.textContent = '照片裡的條碼解不出來。下面是從標籤文字辨識出的候選，請核對後點選，或直接輸入。';
    photoEls.img.src = photo.url;
    photoEls.img.hidden = false;
    photoEls.ocrBox.hidden = false;
    runOcr(photo.img);
  } else {
    photoEls.title.textContent = '手動輸入';
    photoEls.msg.textContent = '輸入標籤上的 SN、PN 或 PPID。';
    photoEls.img.hidden = true;
    photoEls.ocrBox.hidden = true;
  }
  photoEls.dlg.showModal();
}

/** 文字辨識（第一次使用時才下載，約 7 MB，之後會快取） */
let ocrWorkerPromise = null;
function getOcrWorker() {
  if (!ocrWorkerPromise) {
    const base = new URL('../vendor/tesseract/', import.meta.url).href;
    ocrWorkerPromise = import('../vendor/tesseract/tesseract.esm.min.js').then((mod) => {
      const T = mod.default || mod;
      return T.createWorker('eng', 1, {
        workerPath: base + 'worker.min.js',
        corePath: base.replace(/\/$/, ''),
        langPath: base + 'lang',
      });
    });
    ocrWorkerPromise.catch(() => { ocrWorkerPromise = null; });
  }
  return ocrWorkerPromise;
}

/** 從辨識文字找出像 SN / PN / 序號的字串 */
function ocrCandidates(text) {
  const out = [];
  const add = (v) => { v = v.toUpperCase().replace(/\s+/g, ''); if (v.length >= 6 && !out.includes(v)) out.push(v); };
  const t = text.replace(/[|‘’'"`]/g, ' ');
  // 「SN2305168997」「SN:80AD…」「S/N 123…」
  for (const m of t.matchAll(/\b(S\s*\/?\s*N|P\s*\/?\s*N)\s*[:：#]?\s*([0-9A-Z][0-9A-Z-]{5,})/gi)) {
    const key = m[1].replace(/[\s/]/g, '').toUpperCase();
    add(key === 'SN' && /^\d+$/.test(m[2]) ? 'SN' + m[2] : `${key}:${m[2]}`);
  }
  // 其他含數字的長字串（例如 PPID）
  for (const m of t.matchAll(/\b[0-9A-Z][0-9A-Z-]{7,}\b/gi)) if (/\d/.test(m[0]) && /\d.*\d.*\d/.test(m[0])) add(m[0]);
  return out.slice(0, 8);
}

async function runOcr(img) {
  const run = ++ocrRun;
  photoEls.ocrStatus.textContent = '文字辨識中…（第一次使用需下載約 7 MB）';
  try {
    const worker = await getOcrWorker();
    const c = photoCanvas(img, 2000);
    const { data } = await worker.recognize(c);
    if (run !== ocrRun) return;
    const cands = ocrCandidates(data.text || '');
    photoEls.ocrCands.innerHTML = '';
    if (!cands.length) {
      photoEls.ocrStatus.textContent = '沒有辨識到像序號的文字，請直接輸入。';
      return;
    }
    photoEls.ocrStatus.textContent = '文字辨識可能有錯字（例如 3 和 2、6 和 5），請務必核對：';
    for (const v of cands) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = v;
      b.addEventListener('click', () => { photoEls.value.value = v; photoEls.value.focus(); });
      photoEls.ocrCands.appendChild(b);
    }
  } catch (e) {
    console.error('[QRScanner] OCR', e);
    if (run === ocrRun) photoEls.ocrStatus.textContent = '文字辨識無法使用，請直接輸入。';
  }
}

photoEls.dlg.addEventListener('close', () => {
  ocrRun++;
  const v = photoEls.value.value.trim();
  if (photoEls.dlg.returnValue === 'ok' && v) {
    el.home.hidden = true;
    el.scanner.hidden = false;
    showResult({ value: v, kind: '手動輸入' });
  } else if (wantCamera) {
    resumeScan();
  }
  if (manualPhotoUrl) { URL.revokeObjectURL(manualPhotoUrl); manualPhotoUrl = null; }
});

photoEls.input.addEventListener('change', () => handlePhoto(photoEls.input.files?.[0]));
$('btnPhoto').addEventListener('click', openPhoto);
$('btnPhotoHome').addEventListener('click', openPhoto);
$('btnManualHome').addEventListener('click', () => openManual(null));
el.btnStop.addEventListener('click', closeCamera);
el.modeBar.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-mode]'); if (b) setMode(b.dataset.mode); });
renderModeBar();
el.btnNext.addEventListener('click', resumeScan);
// 重新掃描：這筆是剛加入的就從暫存移除（掃錯、不要的），已在清單中的舊紀錄不動
el.btnRedo.addEventListener('click', () => {
  if (current?.isNew) {
    records = records.filter((r) => r.value !== current.value);
    persist();
    toast('已捨棄這筆，重新掃描');
  }
  current = null;
  resumeScan();
});
el.btnRescan.addEventListener('click', resumeScan);
el.btnCopy.addEventListener('click', async () => { if (current) { await copyText(current.value); el.btnCopy.textContent = '已複製'; } });
const curCategory = () => el.resCat.value;
el.btnShare.addEventListener('click', () => current && shareText(messageForOne(current.value, current.kind, curCategory())));
el.btnLine.addEventListener('click', () => current && sendToLine(messageForOne(current.value, current.kind, curCategory())));
el.resCat.addEventListener('change', () => {
  const v = el.resCat.value;
  el.resCat.classList.toggle('unset', !v);
  localStorage.setItem(CAT_KEY, v);
  if (current) setCategory(current.value, v);
});
el.btnOpenUrl.addEventListener('click', () => { const u = current && webURL(current.value); if (u) window.open(u, '_blank', 'noopener'); });

el.camSelect.addEventListener('change', () => {
  localStorage.setItem(CAM_KEY, el.camSelect.value);
  Object.keys(MODES).forEach((m) => localStorage.removeItem(`${ZOOM_KEY}.${m}`));
  startCamera();
});
el.zoom.addEventListener('input', () => {
  localStorage.setItem(zoomKey(), el.zoom.value);
  applyZoom(el.zoom.value);
});
el.btnTorch.addEventListener('click', async () => {
  torchOn = !torchOn;
  try { await track.applyConstraints({ advanced: [{ torch: torchOn }] }); } catch { torchOn = false; }
  el.btnTorch.textContent = torchOn ? '關手電筒' : '手電筒';
});

// 點畫面對焦（Android Chrome 等支援時才有作用；iOS Safari 只能自動對焦）
let tapFocusWarned = false;
el.video.addEventListener('click', async (ev) => {
  if (!track) return;
  const canPoint = caps.focusMode?.includes('single-shot') || caps.focusMode?.includes('manual');
  if (!canPoint) {
    if (!tapFocusWarned) { toast('此瀏覽器不支援點擊對焦，相機會自動對焦'); tapFocusWarned = true; }
    return;
  }
  const r = el.video.getBoundingClientRect();
  const x = (ev.clientX - r.left) / r.width;
  const y = (ev.clientY - r.top) / r.height;
  el.focusMark.style.left = `${ev.clientX - r.left}px`;
  el.focusMark.style.top = `${ev.clientY - r.top}px`;
  el.focusMark.classList.add('show');
  setTimeout(() => el.focusMark.classList.remove('show'), 900);
  try {
    await track.applyConstraints({ advanced: [{ pointsOfInterest: [{ x, y }], focusMode: 'single-shot' }] });
    // 幾秒後回到連續自動對焦，換下一張標籤時不用再點
    setTimeout(() => track?.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}), 4000);
  } catch { /* 忽略 */ }
});

el.btnList.addEventListener('click', openList);
el.btnBack.addEventListener('click', closeList);
el.btnLineAll.addEventListener('click', () => records.length && sendToLine(messageForMany(records)));
el.btnClear.addEventListener('click', () => {
  if (confirm(`確定清空 ${records.length} 筆暫存？`)) { records = []; persist(); renderList(); }
});
el.btnSave.addEventListener('click', () => {
  el.fileName.value = defaultFileName();
  el.saveDialog.showModal();
});
el.saveDialog.addEventListener('close', () => {
  const v = el.saveDialog.returnValue;
  if (v === 'keep' || v === 'clear') saveCSV(el.fileName.value, v === 'clear');
});
el.btnShareFile.addEventListener('click', async () => {
  if (!lastCSV) return;
  try { await navigator.share({ files: [lastCSV] }); } catch { /* 取消 */ }
});

// 切到背景時關相機，回來時自動重開
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (stream) stopStream();
  } else if (wantCamera && !stream) {
    startCamera();
  }
});

// PWA：離線快取
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
