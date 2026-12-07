// lms.js downloadToTemp: LMS 세션의 다운로드 중 '자기 숨은 창'에서 시작된 것만 받는지,
// 한 번에 하나씩만 도는지, 끝난 창에서 늦게 시작된 다운로드는 취소하는지 확인한다(Electron 없이 가짜 세션으로).
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { EventEmitter } = require('node:events');

const src = fs.readFileSync(path.join(__dirname, '../lms.js'), 'utf8');
const code = src.slice(src.indexOf('let dlQueue'), src.indexOf('module.exports'));

const ses = new EventEmitter();
let nextId = 1;
const windows = [];
class FakeWindow {
  constructor() { this.id = nextId++; this.destroyed = false; this.webContents = Object.assign(new EventEmitter(), { id: this.id }); this.url = ''; windows.push(this); }
  loadURL(u) { this.url = u; setImmediate(() => this.webContents.emit('did-finish-load')); return Promise.resolve(); }
  isDestroyed() { return this.destroyed; }
  destroy() { this.destroyed = true; }
}
function fakeItem(name) {
  const item = Object.assign(new EventEmitter(), { name, savePath: '', cancelled: false });
  item.getFilename = () => name; item.setSavePath = (p) => { item.savePath = p; }; item.cancel = () => { item.cancelled = true; };
  return item;
}
// 다운로드를 시작한 창(wc)에서 will-download를 보낸다
function startDownload(wc, name) {
  const item = fakeItem(name), event = { preventDefault() {} };
  ses.emit('will-download', event, item, wc);
  return item;
}
const ctx = { lmsSession: () => ses, BrowserWindow: FakeWindow, PARTITION: 'persist:lms', require, setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); t.unref(); return t; }, setImmediate, Promise, Map, Math, Date, String };
vm.createContext(ctx);
vm.runInContext(code, ctx);

(async () => {
  // 1. 다른 창(사용자가 연 LMS 창)의 다운로드는 가져가지 않는다
  const userWc = Object.assign(new EventEmitter(), { id: 999 });
  const p1 = ctx.downloadToTemp('https://lms/a');
  await new Promise(setImmediate);
  const w1 = windows[0];
  const foreign = startDownload(userWc, 'DS_01.ipynb');
  assert.equal(foreign.savePath, '', '사용자 창 다운로드는 건드리지 않음');
  assert.equal(foreign.cancelled, false);
  const own = startDownload(w1.webContents, 'lecture-a.pdf');
  assert.ok(own.savePath.endsWith('lecture-a.pdf'));
  const second = startDownload(w1.webContents, 'extra.zip');
  assert.equal(second.cancelled, true, '한 요청은 다운로드 하나만 — 같은 창의 두 번째 다운로드는 취소');
  own.emit('done', {}, 'completed');
  const r1 = await p1;
  assert.equal(r1.ok, true); assert.equal(r1.filename, 'lecture-a.pdf');

  // 2. 한 번에 하나씩: 두 번째 요청은 첫 번째가 끝난 뒤에야 창을 연다
  const pA = ctx.downloadToTemp('https://lms/b');
  const pB = ctx.downloadToTemp('https://lms/c');
  await new Promise(setImmediate);
  assert.equal(windows.length, 2, '두 번째 창은 아직 열리지 않음');
  const wB = windows[1];
  // 3. 첫 창이 끝난 뒤 그 창에서 늦게 시작된 다운로드는 다음 항목 것이 되지 않고 취소된다
  const itemB = startDownload(wB.webContents, 'lecture-b.pdf'); itemB.emit('done', {}, 'completed');
  await pA;
  await new Promise(setImmediate);
  const wC = windows[2];
  assert.ok(wC, '두 번째 요청 창이 열림');
  const late = startDownload(w1.webContents, 'late-from-first.ipynb');
  assert.equal(late.cancelled, true, '끝난 창의 늦은 다운로드는 취소');
  assert.equal(late.savePath, '', '다음 항목 자리에 저장되지 않음');
  const itemC = startDownload(wC.webContents, 'lecture-c.pdf'); itemC.emit('done', {}, 'completed');
  const rC = await pB;
  assert.equal(rC.filename, 'lecture-c.pdf');
  console.log('PASS: LMS 다운로드 격리 — 자기 창 다운로드만 받기, 한 번에 하나씩, 끝난 창의 늦은 다운로드 취소');
})().catch((e) => { console.error(e); process.exitCode = 1; });
