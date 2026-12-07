// 보조자료 동기화 안전장치(서버 없이, 메모리 가짜 서버로):
// 50MB 초과로 건너뛴 파일은 서버에서 지우지 않음 / Studeck 폴더가 없으면 멈춤 / 한꺼번에 많이 사라지면 서버 삭제 보류
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { createFileSync } = require('../file-sync');

function fakeServer() {
  const files = {}; let rev = 0; const deletes = [];
  const json = (o, status = 200) => ({ ok: status < 400, status, json: async () => o, arrayBuffer: async () => new ArrayBuffer(0) });
  const fetchImpl = async (url, opt) => {
    const u = new URL(url), p = u.searchParams.get('path');
    if (opt.method === 'GET' && u.pathname === '/files') {
      const since = +u.searchParams.get('since');
      const list = Object.entries(files).filter(([, f]) => f.rev > since).map(([fp, f]) => ({ path: fp, sha256: f.sha, size: f.size, updatedAt: f.updatedAt, deleted: f.deleted }));
      return json({ files: list, cursor: rev, more: false });
    }
    if (opt.method === 'PUT') {
      const buf = Buffer.from(opt.body); const sha = crypto.createHash('sha256').update(buf).digest('hex');
      files[p] = { buf, sha, size: buf.length, updatedAt: Date.now(), deleted: false, rev: ++rev };
      return json({ result: 'stored', file: { sha256: sha, size: buf.length, updatedAt: files[p].updatedAt, deleted: false } });
    }
    if (opt.method === 'DELETE') { deletes.push(p); files[p].deleted = true; files[p].rev = ++rev; return json({ ok: true }); }
    if (opt.method === 'GET' && u.pathname === '/files/content') { const b = files[p].buf; return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; }
    throw new Error('unexpected ' + opt.method + ' ' + url);
  };
  return { fetchImpl, files, deletes };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studeck-fsync-safety-'));
  try {
    const root = path.join(tmp, 'Studeck'), srv = fakeServer();
    const conn = { url: 'http://fake', username: 'u1', token: 't' };
    const fsync = createFileSync({ root: () => root, stateFile: path.join(tmp, 'state.json'), trash: async () => {}, fetchImpl: srv.fetchImpl, fileMax: 1000 });
    const w = (p, s) => { const a = path.join(root, ...p.split('/')); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, s); };
    for (let i = 0; i < 15; i++) w(`과목/보조자료/n${i}.txt`, 'note ' + i);
    let r = await fsync.run(conn);
    assert.equal(r.ok, true); assert.equal(r.uploaded, 15);

    // 1. 파일을 고쳐 크기 제한을 넘김 → 건너뛰지만 서버에서 지우지 않음
    w('과목/보조자료/n0.txt', 'x'.repeat(2000));
    r = await fsync.run(conn);
    assert.equal(r.ok, true); assert.deepEqual(srv.deletes, [], '건너뛴 파일은 서버 삭제 안 함');
    assert.ok(r.skipped.some((s) => s.path === '과목/보조자료/n0.txt'));

    // 2. 하나 지우면 정상적으로 서버 휴지통으로
    fs.rmSync(path.join(root, '과목', '보조자료', 'n1.txt'));
    r = await fsync.run(conn);
    assert.deepEqual(srv.deletes, ['과목/보조자료/n1.txt']);

    // 3. 한꺼번에 많이 사라짐(13개 중 12개) → 서버 삭제 보류
    for (let i = 2; i < 14; i++) fs.rmSync(path.join(root, '과목', '보조자료', `n${i}.txt`));
    r = await fsync.run(conn);
    assert.equal(r.ok, true); assert.equal(r.deleteHeld, 12); assert.equal(srv.deletes.length, 1, '보류: 더 지우지 않음');

    // 4. Studeck 폴더 자체가 없음 → 멈추고 아무것도 지우지 않음
    fs.rmSync(root, { recursive: true, force: true });
    r = await fsync.run(conn);
    assert.equal(r.ok, false); assert.equal(r.folderMissing, true); assert.equal(srv.deletes.length, 1);
    console.log('PASS: 보조자료 동기화 안전장치 — 크기 초과로 건너뛴 파일 서버 삭제 안 함, 대량 삭제 보류, 폴더가 없으면 멈춤');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
