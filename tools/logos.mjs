import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

globalThis.self = globalThis.window = globalThis;
await import('../js/apps.js');
const { owners, repos: extra = [] } = window.STORE;
const headers = process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};

async function api(path, soft = []) {
  const r = await fetch(`https://api.github.com/${path}`, { headers });
  if (soft.includes(r.status)) return null;
  if (!r.ok) throw new Error(`${r.status} ${path}`);
  return r.json();
}

const RANK = [
  /^(\.github\/)?shelf\.(svg|png)$/,
  /^logo\/[^/]*app-icon\.svg$/,
  /^fastlane\/metadata\/android\/en-US\/images\/icon\.png$/,
  /^(desktop\/|assets\/|images\/)?app-icon\.svg$/,
  /^src-tauri\/icons\/128x128@2x\.png$/,
  /^(images|assets|logo)\/[^/]*-icon\.svg$/,
  /^assets\/brand\/png\/256\.png$/,
  /^(web\/|public\/)?favicon\.svg$/,
  /^(web\/|public\/)?icons\/icon-512\.png$/i,
  /^(images|assets)\/app-icon\.png$/,
  /^(app\/|assets\/|assets\/brand\/)?[^/]+\.ico$/
];

const list = new Map();
for (const name of owners) {
  for (let page = 1; ; page++) {
    const batch = await api(`users/${name}/repos?per_page=100&page=${page}`);
    for (const r of batch) if (!r.archived) list.set(r.full_name.toLowerCase(), r);
    if (batch.length < 100) break;
  }
}
for (const full of extra) if (!list.has(full.toLowerCase())) {
  const r = await api(`repos/${full}`, [404]);
  if (r) list.set(full.toLowerCase(), r);
}
if (!list.size) throw new Error('no repositories');

mkdirSync('images/logos', { recursive: true });
const logos = {};
const keep = new Set();
for (const [key, repo] of [...list].sort()) {
  if (repo.fork) {
    const releases = await api(`repos/${repo.full_name}/releases?per_page=10`);
    if (!releases.some(r => !r.draft && r.assets.length)) continue;
  }
  const tree = await api(`repos/${repo.full_name}/git/trees/${encodeURIComponent(repo.default_branch)}?recursive=1`, [404, 409]);
  if (!tree) continue;
  const files = tree.tree.filter(f => f.type === 'blob' && f.size < 300000);
  const own = `brand/${repo.name.toLowerCase().split('-').pop()}.svg`;
  const hit = RANK.map(re => files.find(f => re.test(f.path))).find(Boolean) || files.find(f => f.path === own);
  if (!hit) continue;
  const r = await fetch(`https://raw.githubusercontent.com/${repo.full_name}/${repo.default_branch}/${encodeURI(hit.path)}`);
  if (!r.ok) throw new Error(`${r.status} ${repo.full_name}/${hit.path}`);
  const name = `${key.replace('/', '__')}.${hit.path.split('.').pop().toLowerCase()}`;
  writeFileSync(`images/logos/${name}`, Buffer.from(await r.arrayBuffer()));
  keep.add(name);
  logos[key] = `images/logos/${name}?v=${hit.sha.slice(0, 7)}`;
  console.log(repo.full_name, hit.path);
}
for (const f of readdirSync('images/logos')) if (!keep.has(f)) rmSync(`images/logos/${f}`);
writeFileSync('js/logos.js', `window.LOGOS = ${JSON.stringify(logos, null, 2)};\n`);
