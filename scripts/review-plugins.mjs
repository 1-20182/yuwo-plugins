#!/usr/bin/env node
/**
 * 鱼窝插件仓库 —— 机器人智能审查。
 * 逐条机器校验，不通过退出码 1（供 GitHub Actions 拦截 PR）。
 * 用法：node scripts/review-plugins.mjs [repoRoot]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const warns = [];
const ok = [];

const CATS = new Set(['tool', 'chat', 'ai', 'space']);
const RUNTIMES = new Set(['declarative', 'sandboxed-webview']);
const ID_RE = /^plg-[a-z0-9-]{2,64}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const MAX_BYTES = 10 * 1024 * 1024;
// 权限 id 白名单（与 apps/web/src/plugins/pluginManifest.ts 对齐的常见集合）
// 权限 id：点分段，每段允许字母数字（含驼峰大写），如 ui.openPanel / hook.afterSend / fs.read
const PERM_RE = /^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)+$/;

function fail(msg) { errors.push(msg); }
function warn(msg) { warns.push(msg); }
function pass(msg) { ok.push(msg); }

const catalogPath = path.join(root, 'catalog.json');
if (!fs.existsSync(catalogPath)) {
  console.error('缺少 catalog.json');
  process.exit(1);
}
let catalog;
try { catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8')); }
catch (e) { console.error('catalog.json 解析失败:', e.message); process.exit(1); }

if (!Array.isArray(catalog.plugins)) fail('catalog.plugins 不是数组');
const seen = new Set();

for (const p of catalog.plugins) {
  const slug = p.slug || '(no-slug)';
  // 1. 必填字段
  for (const k of ['slug', 'id', 'name', 'version', 'category', 'runtime', 'description', 'package']) {
    if (!p[k]) fail(`${slug}: 缺字段 ${k}`);
  }
  // 2. id / semver / category / runtime
  if (p.id && !ID_RE.test(p.id)) fail(`${slug}: id 不合规则 ${p.id}`);
  if (p.version && !SEMVER_RE.test(p.version)) fail(`${slug}: version 非 SemVer ${p.version}`);
  if (p.category && !CATS.has(p.category)) fail(`${slug}: category 非法 ${p.category}`);
  if (p.runtime && !RUNTIMES.has(p.runtime)) fail(`${slug}: runtime 非法 ${p.runtime}`);
  if (p.description && p.description.length > 200) fail(`${slug}: description 超 200 字`);
  if (seen.has(p.id)) fail(`${slug}: 重复 id ${p.id}`);
  seen.add(p.id);

  // 3. 权限 id 格式 + reason
  for (const perm of p.permissions || []) {
    if (!perm.id || !PERM_RE.test(perm.id)) fail(`${slug}: 权限 id 非法 ${perm.id}`);
    if (!perm.reason || String(perm.reason).trim().length < 4) fail(`${slug}: 权限 ${perm.id} 缺 reason`);
  }

  // 4. 包存在 / 大小 / ZIP 安全 / 与 catalog 一致
  const pkg = path.join(root, String(p.package || '').replace(/^plugins\//, 'plugins/'));
  if (!fs.existsSync(pkg)) fail(`${slug}: 包不存在 ${p.package}`);
  else {
    const size = fs.statSync(pkg).size;
    if (size > MAX_BYTES) fail(`${slug}: 包超 10 MiB (${size})`);
    if (p.sizeBytes && size !== p.sizeBytes) warn(`${slug}: sizeBytes 不符（catalog ${p.sizeBytes} / 实际 ${size}）`);
    // ZIP 局部头检查路径穿越
    const buf = fs.readFileSync(pkg);
    const sig = buf.subarray(0, 4).toString('binary');
    if (!['PK\u0003\u0004', 'PK\u0005\u0006', 'PK\u0007\u0008'].includes(sig)) fail(`${slug}: 不是合法 ZIP`);
    // 只检查 ZIP 中央目录/局部头里的文件名条目，不做整包文本匹配（正文含 ../ 是合法的）。
    // 文件名条目紧跟 PK\x03\x04 头：偏移 30 起为名字长度、32 起为额外字段长度。
    let cursor = 0, entries = 0;
    while ((cursor = buf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), cursor)) !== -1) {
      const nameLen = buf.readUInt16LE(cursor + 26);
      const extraLen = buf.readUInt16LE(cursor + 28);
      const name = buf.subarray(cursor + 30, cursor + 30 + nameLen).toString('utf8');
      if (/(^|\/)\.\.(\/|$)/.test(name) || path.isAbsolute(name) || name.includes('\\')) {
        fail(`${slug}: 包内路径不安全 ${name}`);
      }
      cursor += 30 + nameLen + extraLen;
      entries++;
      if (entries > 500) break;
    }
    if (entries === 0) fail(`${slug}: ZIP 无有效文件条目`);
  }

  // 5. 分类目录源码 + manifest 一致
  const srcDir = path.join(root, 'category', p.category || '?', slug);
  const manifestPath = path.join(srcDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) fail(`${slug}: 分类目录缺 manifest.json (${srcDir})`);
  else {
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (m.id !== p.id) fail(`${slug}: 源码 manifest.id 与 catalog 不符`);
      if (m.category !== p.category) fail(`${slug}: 源码 manifest.category 与目录不符`);
    } catch (e) { fail(`${slug}: manifest.json 解析失败 ${e.message}`); }
  }
  pass(`${slug}: 结构/字段/包 校验完成`);
}

console.log(`审查 ${catalog.plugins.length} 个插件：`);
for (const m of ok) console.log('  ✅', m);
for (const m of warns) console.log('  ⚠️ ', m);
for (const m of errors) console.log('  ❌', m);
console.log(`\n结果：${ok.length} 通过 / ${warns.length} 警告 / ${errors.length} 错误`);
process.exit(errors.length ? 1 : 0);
