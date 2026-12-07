// 보조자료 파일을 서버 개인 공간과 맞춘다. 수업자료·과제는 LMS에서 다시 받을 수 있어서 각 기기에만 둔다(서버 용량 절약).
// 학기 정리: 서버가 파일을 expired로 알리면(종강 + 유예 지남) 이 기기 파일은 그대로 두고 다시 올리지 않는다.
//   이 기기에서 그 파일을 고치면 새 학기 파일로 다시 올린다.
// 마지막으로 맞춘 상태(base)와 비교해 바뀐 쪽만 전송한다. 양쪽이 모두 바뀌면 둘 다 서버에 올려
// 나중 수정이 현재 파일이 되고 다른 쪽은 서버의 "이전 버전"으로 남는다(선택 창 없음).
// 서버에서 지워진 파일은 이 기기의 휴지통(Windows 휴지통/macOS 휴지통)으로 옮긴다.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { atomicJSON } = require('./sync-storage');

const SYNCED = new Set(['보조자료']);                    // 과목/<분류>/... 중 서버에 올리는 분류
const isSynced = p => SYNCED.has(String(p).split('/')[1]);
const SKIP_DIRS = new Set(['.gradle', 'build', 'node_modules', '.idea', '.git', '.studeck', '__pycache__']);
const SKIP_FILES = /^(\.DS_Store|Thumbs\.db|desktop\.ini|~\$.*|.*\.tmp|.*\.crdownload)$/i;
const VIDEO = /\.(mp4|mov|avi|mkv|webm|wmv|m4v)$/i;

// 이 개수와 기록의 30% 중 큰 값보다 많이 한 번에 지워지면 서버 삭제를 보류한다
const DELETE_HOLD_MIN = 10, DELETE_HOLD_RATIO = 0.3;

const sha256File =file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// 서버에 올릴 로컬 파일 목록: { '과목/보조자료/a.pdf': { abs, size, mtimeMs } } + 건너뛴 파일
function scanLocal(root, fileMax) {
  const files = {}, skipped = [];
  if (!fs.existsSync(root)) return { files, skipped };
  for (const course of fs.readdirSync(root, { withFileTypes: true })) {
    if (!course.isDirectory() || course.name.startsWith('.') || course.name === '삭제한 파일') continue;
    for (const cat of SYNCED) {
      const base = path.join(root, course.name, cat);
      if (!fs.existsSync(base)) continue;
      const walk = (dir, rel) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          const abs = path.join(dir, e.name), key = (rel + '/' + e.name).normalize('NFC');
          if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(abs, key); continue; }
          if (!e.isFile() || SKIP_FILES.test(e.name)) continue;
          const st = fs.statSync(abs);
          if (VIDEO.test(e.name)) { skipped.push({ path: key, reason: '동영상' }); continue; }
          if (st.size > fileMax) { skipped.push({ path: key, reason: '50MB 초과' }); continue; }
          files[key] = { abs, size: st.size, mtimeMs: Math.trunc(st.mtimeMs) };
        }
      };
      walk(base, (course.name + '/' + cat).normalize('NFC'));
    }
  }
  return { files, skipped };
}

function createFileSync({ root, stateFile, trash, fetchImpl = fetch, now = Date.now, fileMax = 50 * 1024 * 1024 }) {
  const empty = owner => ({ owner, cursor: 0, remote: {}, base: {} });
  const load = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return empty(''); } };

  async function api(conn, method, url, body, raw) {
    const res = await fetchImpl(conn.url.replace(/\/+$/, '') + url, {
      method, body,
      headers: { authorization: 'Bearer ' + conn.token, ...(body ? { 'content-type': 'application/octet-stream' } : {}) },
      signal: AbortSignal.timeout(120000),
    });
    if (res.status === 401) throw new Error('서버 로그인이 만료됐습니다. 다시 로그인해 주세요.');
    if (res.status === 413) { const j = await res.json().catch(() => ({})); throw Object.assign(new Error(j.error === 'quota' ? `서버 저장 공간(${j.limit ? Math.round(j.limit / 1048576) + 'MB' : '할당량'})이 가득 찼습니다.` : '파일이 너무 큽니다.'), { code: j.error || 'too_large', limit: j.limit }); }
    if (!res.ok) throw new Error('파일 서버 오류(' + res.status + ')');
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  }
  const q = p => '?path=' + encodeURIComponent(p);

  async function run(conn) {
    const stats = { uploaded: 0, downloaded: 0, removedRemote: 0, trashedLocal: 0, kept: 0, skipped: [], quotaFull: false };
    const dir = root();
    let st = load();
    const owner = conn.url + '|' + conn.username;
    const fresh = st.owner !== owner;
    if (fresh) st = empty(owner);
    const save = () => atomicJSON(stateFile, st);
    try {
      // 1. 서버 변경분 받기
      for (;;) {
        const page = await api(conn, 'GET', '/files?since=' + st.cursor);
        for (const f of page.files) st.remote[f.path] = { sha: f.sha256, size: f.size, updatedAt: f.updatedAt, deleted: f.deleted, expired: !!f.expired, expiresAt: f.expiresAt || 0, term: f.term || '' };
        st.cursor = page.cursor;
        if (!page.more) break;
      }
      save();
      // 처음 맞추는 기기인데 서버에 이미 파일이 있으면 "서버 데이터로 시작":
      // 서버와 내용이 다르거나 서버에 없는 이 기기 파일은 올리지 않고 .studeck/서버 전환 전 보관/ 으로 옮겨 둔다.
      if (fresh && Object.entries(st.remote).some(([p, f]) => isSynced(p) && !f.deleted && !f.expired)) {
        const keep = path.join(dir, '.studeck', '서버 전환 전 보관');
        for (const [p, f] of Object.entries(scanLocal(dir, Infinity).files)) {
          const r = st.remote[p];
          if (r && !r.deleted && r.size === f.size && sha256File(f.abs) === r.sha) continue;   // 서버와 같음(정리된 파일도 같으면 그대로)
          const dest = path.join(keep, ...p.split('/'));
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.renameSync(f.abs, fs.existsSync(dest) ? dest + '-' + Date.now() : dest);
          stats.setAside = (stats.setAside || 0) + 1;
        }
      }
      // 2. 이 기기 파일 훑기(크기·시각이 같으면 지난번 해시 재사용)
      // Studeck 폴더 자체를 못 찾으면(바탕화면 위치 변경·드라이브 분리 등) 아무것도 지운 걸로 보지 않고 멈춘다
      if (!fs.existsSync(dir) && Object.keys(st.base).some(isSynced)) {
        save();
        return { ok: false, error: 'Studeck 폴더를 찾지 못해 보조자료 동기화를 멈췄어요. 폴더 위치를 확인해 주세요.', folderMissing: true, ...stats };
      }
      const { files: local, skipped } = scanLocal(dir, fileMax);
      stats.skipped = skipped;
      // 50MB 초과·동영상처럼 건너뛴 파일은 '지운 파일'이 아니다 — 서버 판단에서 빼고 지난 기록을 그대로 둔다
      const skippedPaths = new Set(skipped.map((s) => s.path));
      // 한 번에 많이 지워지면(폴더를 잘못 옮겼거나 일부만 보이는 경우) 서버 삭제를 보류하고 알린다
      const willDelete = Object.keys(st.base).filter((p) => isSynced(p) && !local[p] && !skippedPaths.has(p)
        && st.remote[p] && !st.remote[p].deleted && !st.remote[p].expired && st.remote[p].sha === st.base[p].sha);
      const baseCount = Object.keys(st.base).filter(isSynced).length;
      const holdDeletes = willDelete.length > Math.max(DELETE_HOLD_MIN, Math.ceil(baseCount * DELETE_HOLD_RATIO));
      if (holdDeletes) { stats.deleteHeld = willDelete.length; }
      for (const [p, f] of Object.entries(local)) {
        const b = st.base[p];
        f.sha = b && b.size === f.size && b.mtimeMs === f.mtimeMs ? b.sha : sha256File(f.abs);
      }
      const absOf = p => path.join(dir, ...p.split('/'));
      const remoteSha = p => (st.remote[p] && !st.remote[p].deleted && !st.remote[p].expired ? st.remote[p].sha : null);
      const record = (p, sha) => {
        if (!sha) { delete st.base[p]; return; }
        const s = fs.statSync(absOf(p));
        st.base[p] = { sha, size: s.size, mtimeMs: Math.trunc(s.mtimeMs) };
      };
      const upload = async (p, f) => {
        const r = await api(conn, 'PUT', '/files/content' + q(p) + '&updatedAt=' + f.mtimeMs, fs.readFileSync(f.abs));
        st.remote[p] = { sha: r.file.sha256, size: r.file.size, updatedAt: r.file.updatedAt, deleted: r.file.deleted, expired: !!r.file.expired, expiresAt: r.file.expiresAt || 0, term: r.file.term || '' };
        if (r.result === 'stored') stats.uploaded++;
        return r;
      };
      const download = async p => {
        const buf = await api(conn, 'GET', '/files/content' + q(p), undefined, true);
        const abs = absOf(p), tmp = abs + '.studeck-download';
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(tmp, buf); fs.renameSync(tmp, abs);
        const t = new Date(st.remote[p].updatedAt); fs.utimesSync(abs, t, t);
        stats.downloaded++;
        record(p, st.remote[p].sha);
      };
      // 3. 파일별 판단
      // 보조자료만 판단한다. 예전 앱이 서버에 올린 과제는 건드리지 않는다(지우면 다른 기기의 과제 파일이 휴지통으로 가므로) — 학기 정리로 사라진다
      const all = new Set([...Object.keys(local), ...Object.keys(st.remote), ...Object.keys(st.base)].filter(isSynced));
      for (const p of all) {
        try {
          if (skippedPaths.has(p)) continue;
          const R = st.remote[p];
          if (R && R.expired && !R.deleted) {
            // 학기 정리된 파일: 이 기기 파일은 지우지 않는다. 내용이 같으면 그대로, 고쳤으면 새 학기 파일로 올린다
            const L0 = local[p];
            if (!L0) { record(p, null); continue; }
            if (L0.sha === R.sha) { record(p, L0.sha); stats.expiredKept = (stats.expiredKept || 0) + 1; continue; }
            const r = await upload(p, L0);
            if (r.file.sha256 === L0.sha && !r.file.deleted && !r.file.expired) record(p, L0.sha);
            continue;
          }
          const L = local[p], baseSha = st.base[p]?.sha || null, rSha = remoteSha(p), lSha = L?.sha || null;
          const localChanged = lSha !== baseSha, remoteChanged = rSha !== baseSha;
          if (lSha && lSha === rSha) { record(p, lSha); continue; }        // 이미 같음
          if (!localChanged && !remoteChanged) continue;
          if (localChanged && !remoteChanged) {
            if (L) { const r = await upload(p, L); if (r.file.sha256 === lSha && !r.file.deleted) record(p, lSha); }
            else if (rSha) {                                                // 이 기기에서 지움 → 서버 휴지통
              if (holdDeletes) continue;                                    // 대량 삭제 보류: 기록 그대로 두고 다음에 다시 판단
              await api(conn, 'DELETE', '/files' + q(p) + '&updatedAt=' + now());
              st.remote[p] = { ...st.remote[p], deleted: true }; stats.removedRemote++; record(p, null);
            } else record(p, null);
            continue;
          }
          if (!localChanged && remoteChanged) {
            if (rSha) await download(p);
            else if (L) { await trash(L.abs); stats.trashedLocal++; record(p, null); }   // 서버에서 지워짐
            else record(p, null);
            continue;
          }
          // 양쪽 모두 바뀜: 이 기기 것도 올려 서버가 시각으로 정한다(진 쪽은 이전 버전으로 남음)
          if (L) {
            const r = await upload(p, L);
            if (r.file.deleted || r.file.sha256 !== lSha) {
              stats.kept++;
              if (r.file.deleted) { await trash(L.abs); stats.trashedLocal++; record(p, null); } else await download(p);
            } else record(p, lSha);
          } else if (rSha) await download(p);                                // 이 기기 삭제 vs 서버 수정 → 수정 유지
          else record(p, null);
        } catch (e) {
          if (e.code === 'quota') { stats.quotaFull = true; stats.quotaLimit = e.limit || 0; stats.skipped.push({ path: p, reason: '저장 공간 부족' }); continue; }
          if (e.code === 'too_large') { stats.skipped.push({ path: p, reason: '50MB 초과' }); continue; }
          throw e;
        }
      }
      save();
      return { ok: true, ...stats };
    } catch (error) {
      save();
      return { ok: false, error: error.name === 'TimeoutError' ? '파일 서버 응답이 없습니다.' : error.message, ...stats };
    }
  }

  // 서버에 있는 보조자료(정리·삭제된 것 제외)와, 학기 정리로 서버에서만 빠진 파일 목록
  const remoteFiles = () => Object.fromEntries(Object.entries(load().remote).filter(([p]) => isSynced(p)));
  return { run, reset: () => atomicJSON(stateFile, empty('')), remoteFiles };
}

module.exports = { createFileSync, scanLocal, SYNCED, isSynced };
