/* sync.js：把本地 HEAD 通过 GitHub Data API 推到 MR0CS/zeguo-changjuan 的 main（本机 git push 被代理挡时用）
 * 用法（Git Bash）：export GH_TOKEN=$(printf "protocol=https\nhost=github.com\n\n" | git credential fill | grep '^password=' | sed 's/^password=//') && node sync.js
 * 说明：远端父提交若与本地 HEAD~1 不同但 tree 相同（远端提交时区被写作 +0000 造成 sha 不同），也照常接续。
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const TOKEN = process.env.GH_TOKEN;
const REPO = process.env.GH_REPO || 'MR0CS/zeguo-changjuan';
const API = `https://api.github.com/repos/${REPO}`;
const headers = { Authorization: `Bearer ${TOKEN}`, 'User-Agent': 'zeguo-sync', 'Content-Type': 'application/json', Accept: 'application/vnd.github+json' };
async function gh(method, url, body) {
  const r = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${url} -> ${r.status} ${t}`);
  return t ? JSON.parse(t) : null;
}
const git = (cmd) => execSync(cmd, { cwd: __dirname, encoding: 'utf8' });
(async () => {
  if (!TOKEN) throw new Error('GH_TOKEN missing');
  const parentLocal = git('git rev-parse HEAD~1').trim();
  const ref = await gh('GET', `${API}/git/ref/heads/main`);
  const parent = ref.object.sha;
  if (parent !== parentLocal) {
    const rp = await gh('GET', `${API}/git/commits/${parent}`);
    const lt = git('git show -s --format=%T HEAD~1').trim();
    if (rp.tree.sha !== lt) throw new Error('remote main tree differs from local parent tree');
    console.log('note: remote parent', parent, 'has same tree as local parent', parentLocal);
  }
  const parentCommit = await gh('GET', `${API}/git/commits/${parent}`);
  const baseTree = parentCommit.tree.sha;
  const names = git('git -c core.quotepath=false diff --name-only -z HEAD~1 HEAD').split('\0').filter(Boolean);
  const modeMap = {};
  const raw = git('git -c core.quotepath=false diff --raw -z --no-renames HEAD~1 HEAD').split('\0');
  for (let i = 0; i + 1 < raw.length; i += 2) modeMap[raw[i + 1]] = raw[i].replace(/^:/, '').split(' ')[1];
  const entries = [];
  for (const name of names) {
    const full = path.join(__dirname, name);
    if (!fs.existsSync(full)) {
      // 删除的文件：tree 里以 sha: null 表示移除
      entries.push({ path: name, mode: '100644', type: 'blob', sha: null });
      continue;
    }
    const buf = fs.readFileSync(full);
    const blob = await gh('POST', `${API}/git/blobs`, { content: buf.toString('base64'), encoding: 'base64' });
    entries.push({ path: name, mode: modeMap[name] || '100644', type: 'blob', sha: blob.sha });
  }
  const tree = await gh('POST', `${API}/git/trees`, { base_tree: baseTree, tree: entries });
  const an = git('git log -1 --format=%an').trim(), ae = git('git log -1 --format=%ae').trim(), ad = git('git log -1 --format=%aI').trim();
  const msg = git('git log -1 --format=%B');
  const commit = await gh('POST', `${API}/git/commits`, { message: msg, tree: tree.sha, parents: [parent], author: { name: an, email: ae, date: ad }, committer: { name: an, email: ae, date: ad } });
  await gh('PATCH', `${API}/git/refs/heads/main`, { sha: commit.sha, force: false });
  const localTree = git('git show -s --format=%T HEAD').trim();
  console.log('changed files:', names.length, '| remote tree:', tree.sha, '| local tree:', localTree, '| tree match:', tree.sha === localTree);
  console.log('REMOTE_COMMIT=' + commit.sha);
})().catch(e => { console.error('PUSH FAILED', e.message); process.exit(1); });
