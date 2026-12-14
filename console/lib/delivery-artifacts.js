const crypto = require('crypto');
const fsp = require('fs/promises');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { assertWithin, ensureDir, exists, normalizeUserPath } = require('./fs-utils');
const { normalizeApps } = require('./workspace');
const { riskSummary } = require('./risk-decision');
const { DELIVERY_FILES, readWorkflowDefinition } = require('./workflow');

const execFileAsync = promisify(execFile);
const [UNIT_TEST_REPORT, COVERAGE_REPORT, RELEASE_CHECKLIST] = DELIVERY_FILES;
const RELEASE_DIR = path.posix.dirname(RELEASE_CHECKLIST);
const EVIDENCE_FILE = '.workflow/delivery.json';

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

async function git(args, cwd) {
  const { stdout } = await execFileAsync('git', args, { cwd, windowsHide: true, maxBuffer: 20 * 1024 * 1024 });
  return stdout;
}

async function readWorkspaceConfig(workspacePath) {
  const filePath = path.join(workspacePath, '.workflow', 'workspace.json');
  if (!(await exists(filePath))) return {};
  return JSON.parse(await fsp.readFile(filePath, 'utf8'));
}

async function resolveRepositories(workspacePath) {
  const config = await readWorkspaceConfig(workspacePath);
  const apps = normalizeApps(config.apps, config.appPaths);
  const repositories = [];
  for (const app of apps) {
    const worktreePath = path.resolve(workspacePath, app.worktreePath || path.join('apps', app.name));
    assertWithin(workspacePath, worktreePath);
    const hasWorktree = await exists(path.join(worktreePath, '.git'));
    // A domain catalog may list dozens of other services. Only the demand worktrees belong to this release.
    if (!hasWorktree && app.referenceOnly && !app.featureBranch) continue;
    if (!hasWorktree && app.referenceOnly) throw new Error(`未找到指定分支的需求工作树：${app.name}`);
    const repoPath = hasWorktree ? worktreePath : app.sourcePath;
    if (!repoPath || !(await exists(path.join(repoPath, '.git')))) throw new Error(`找不到应用仓库：${app.name}`);
    repositories.push({ name: app.name, path: repoPath, expectedBranch: app.featureBranch, type: app.type || 'java-backend' });
  }
  const appsDir = path.join(workspacePath, 'apps');
  if (await exists(appsDir)) {
    for (const entry of await fsp.readdir(appsDir, { withFileTypes: true })) {
      const repoPath = path.join(appsDir, entry.name);
      if (entry.isDirectory() && !repositories.some((repo) => path.relative(repo.path, repoPath) === '') &&
          await exists(path.join(repoPath, '.git'))) {
        repositories.push({ name: entry.name, path: repoPath, type: 'java-backend' });
      }
    }
  }
  if (!repositories.length) throw new Error('未配置可读取的应用仓库；请先在 Workspace 中关联应用代码');
  const names = new Set();
  for (const repo of repositories) {
    if (names.has(repo.name)) throw new Error(`重复的交付应用名，请核对目录：${repo.name}`);
    names.add(repo.name);
  }
  return repositories.sort((left, right) => left.name.localeCompare(right.name, 'en'));
}

async function untrackedDigest(repoPath, status) {
  const files = status.split('\0').filter((line) => line.startsWith('?? ')).map((line) => line.slice(3));
  const values = [];
  for (const relativePath of files) {
    const filePath = path.join(repoPath, relativePath);
    const stat = await fsp.lstat(filePath);
    if (stat.isFile()) values.push([relativePath, sha256(await fsp.readFile(filePath))]);
    if (stat.isSymbolicLink()) values.push([relativePath, await fsp.readlink(filePath)]);
  }
  return sha256(JSON.stringify(values));
}

async function repositorySnapshot(repository) {
  const [status, unstaged, staged, branch, commit] = await Promise.all([
    git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], repository.path),
    git(['diff', '--binary', '--no-ext-diff'], repository.path),
    git(['diff', '--binary', '--cached', '--no-ext-diff'], repository.path),
    git(['branch', '--show-current'], repository.path),
    git(['rev-parse', 'HEAD'], repository.path),
  ]);
  if (repository.expectedBranch && repository.expectedBranch !== branch.trim()) {
    throw new Error(`应用 ${repository.name} 当前分支与需求分支 ${repository.expectedBranch} 不一致`);
  }
  const snapshot = {
    name: repository.name,
    path: repository.path,
    type: repository.type || 'java-backend',
    branch: branch.trim(),
    commit: commit.trim(),
    dirty: Boolean(status),
    status: status.replace(/\0/g, '\n').trimEnd(),
    changesDigest: sha256([status, unstaged, staged, await untrackedDigest(repository.path, status)].join('\n---\n')),
  };
  if (!snapshot.commit) throw new Error(`应用不是有效 Git 仓库：${repository.path}`);
  return snapshot;
}

async function deliverySnapshot(workspacePathValue) {
  const workspacePath = normalizeUserPath(workspacePathValue);
  const repositories = await resolveRepositories(workspacePath);
  const apps = [];
  for (const repository of repositories) apps.push(await repositorySnapshot(repository));
  const canonical = apps.map(({ name, type, branch, commit, dirty, changesDigest }) => ({ name, type, branch, commit, dirty, changesDigest }));
  return { workspacePath, apps, fingerprint: sha256(JSON.stringify(canonical)) };
}

async function walkFiles(root, predicate, result = []) {
  if (!(await exists(root))) return result;
  if ((await fsp.lstat(root)).isSymbolicLink()) throw new Error(`不能采集链接目录：${root}`);
  for (const entry of await fsp.readdir(root, { withFileTypes: true })) {
    const fullPath = path.join(root, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`请使用实际文件，不能采集符号链接：${fullPath}`);
    if (entry.isDirectory()) await walkFiles(fullPath, predicate, result);
    else if (predicate(fullPath)) result.push(fullPath);
  }
  return result;
}

function attributes(fragment) {
  const result = {};
  for (const match of String(fragment || '').matchAll(/([\w:-]+)="([^"]*)"/g)) result[match[1]] = match[2];
  return result;
}

function number(value) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

async function collectSurefire(app) {
  const files = [];
  for (const dir of ['target/surefire-reports', 'target/failsafe-reports']) {
    await walkFiles(path.join(app.path, dir), (filePath) => /^TEST-.*\.xml$/i.test(path.basename(filePath)), files);
  }
  if (!files.length) throw new Error(`应用 ${app.name} 未找到 Surefire/Failsafe XML 测试报告`);
  const totals = { tests: 0, failures: 0, errors: 0, skipped: 0, time: 0 };
  const sources = [];
  for (const filePath of files.sort()) {
    const content = await fsp.readFile(filePath, 'utf8');
    const xml = content.replace(/<!--[\s\S]*?-->/g, '');
    if (/<testsuites\b/i.test(xml)) throw new Error(`请提供单个 Surefire/Failsafe testsuite XML：${filePath}`);
    const match = xml.match(/<testsuite\b([^>]*)>/i);
    if (!match || (!match[1].trimEnd().endsWith('/') && !/<\/testsuite>/.test(content))) throw new Error(`测试 XML 无法解析：${filePath}`);
    const attrs = attributes(match[1]);
    for (const field of ['tests', 'errors', 'failures', 'skipped']) {
      if (!/^\d+$/.test(attrs[field] ?? (field === 'skipped' ? '0' : ''))) throw new Error(`测试 XML 计数无效：${filePath} / ${field}`);
    }
    totals.tests += number(attrs.tests);
    totals.failures += number(attrs.failures);
    totals.errors += number(attrs.errors);
    totals.skipped += number(attrs.skipped);
    totals.time += number(attrs.time);
    sources.push({ path: filePath, sha256: sha256(content), mtimeMs: (await fsp.stat(filePath)).mtimeMs });
  }
  return { app: app.name, totals, sources };
}

function coveragePercent(covered, missed) {
  const total = covered + missed;
  return total ? `${((covered / total) * 100).toFixed(2)}%` : '无数据';
}

async function collectJacoco(app) {
  const candidates = [
    path.join(app.path, 'target/site/jacoco/jacoco.xml'),
    path.join(app.path, 'target/site/jacoco-aggregate/jacoco.xml'),
  ];
  const filePath = candidates.find((candidate) => require('fs').existsSync(candidate));
  if (!filePath) throw new Error(`应用 ${app.name} 未找到 JaCoCo XML 报告`);
  const content = await fsp.readFile(filePath, 'utf8');
  if (!/<\/report>/.test(content)) throw new Error(`JaCoCo XML 未完整生成：${filePath}`);
  const counters = {};
  for (const match of content.matchAll(/<counter\b([^>]*)\/?\s*>/gi)) {
    const attrs = attributes(match[1]);
    if (!/^\d+$/.test(attrs.missed) || !/^\d+$/.test(attrs.covered)) throw new Error(`JaCoCo 计数无效：${filePath}`);
    if (attrs.type) counters[attrs.type] = { missed: number(attrs.missed), covered: number(attrs.covered) };
  }
  if (!counters.INSTRUCTION) throw new Error(`应用 ${app.name} 的 JaCoCo XML 缺少 INSTRUCTION 计数器`);
  return { app: app.name, path: filePath, sha256: sha256(content), mtimeMs: (await fsp.stat(filePath)).mtimeMs, counters };
}

function relativeOrAbsolute(workspacePath, filePath) {
  const relative = path.relative(workspacePath, filePath).replace(/\\/g, '/');
  return relative.startsWith('..') ? filePath.replace(/\\/g, '/') : relative;
}

function unitTestMarkdown(snapshot, results, issues) {
  const totals = results.reduce((sum, item) => ({
    tests: sum.tests + item.totals.tests,
    failures: sum.failures + item.totals.failures,
    errors: sum.errors + item.totals.errors,
    skipped: sum.skipped + item.totals.skipped,
    time: sum.time + item.totals.time,
  }), { tests: 0, failures: 0, errors: 0, skipped: 0, time: 0 });
  return [
    '# 单元测试报告', '',
    `<!-- delivery-fingerprint: ${snapshot.fingerprint} -->`,
    `- 证据更新时间：${snapshot.evidenceAt}`,
    `- 代码指纹：\`${snapshot.fingerprint}\``,
    `- 结论：${issues.length ? '未通过' : '通过'}`,
    ...issues.map((issue) => `- ${issue}`),
    '', '## 应用版本', '',
    '| 应用 | 分支 | 提交 | 工作树 |', '| --- | --- | --- | --- |',
    ...snapshot.apps.map((app) => `| ${app.name} | ${app.branch || 'HEAD'} | ${app.commit} | ${app.dirty ? '含本地改动' : '干净'} |`),
    '', '## 汇总', '',
    '| 测试数 | 失败 | 错误 | 跳过 | 耗时（秒） |', '| ---: | ---: | ---: | ---: | ---: |',
    `| ${totals.tests} | ${totals.failures} | ${totals.errors} | ${totals.skipped} | ${totals.time.toFixed(3)} |`,
    '', '## 应用明细', '',
    '| 应用 | 测试数 | 失败 | 错误 | 跳过 |', '| --- | ---: | ---: | ---: | ---: |',
    ...results.map((item) => `| ${item.app} | ${item.totals.tests} | ${item.totals.failures} | ${item.totals.errors} | ${item.totals.skipped} |`),
    '', '## 原始证据', '',
    ...results.flatMap((item) => item.sources.map((source) => `- ${item.app}：\`${relativeOrAbsolute(snapshot.workspacePath, source.path)}\`，SHA-256 \`${source.sha256}\``)),
    '',
  ].join('\n');
}

function coverageMarkdown(snapshot, results) {
  const rows = results.map((item) => {
    const instruction = item.counters.INSTRUCTION;
    const branch = item.counters.BRANCH || { missed: 0, covered: 0 };
    const line = item.counters.LINE || { missed: 0, covered: 0 };
    return { app: item.app, bytecode: coveragePercent(instruction.covered, instruction.missed), branch: coveragePercent(branch.covered, branch.missed), line: coveragePercent(line.covered, line.missed) };
  });
  return [
    '# JaCoCo 字节码覆盖率报告', '',
    `<!-- delivery-fingerprint: ${snapshot.fingerprint} -->`,
    `- 证据更新时间：${snapshot.evidenceAt}`,
    `- 代码指纹：\`${snapshot.fingerprint}\``,
    '- 字节码覆盖率采用 JaCoCo `INSTRUCTION` 计数器。',
    '', '## 覆盖率', '',
    '| 应用 | 字节码覆盖率 | 分支覆盖率 | 行覆盖率 |', '| --- | ---: | ---: | ---: |',
    ...rows.map((row) => `| ${row.app} | ${row.bytecode} | ${row.branch} | ${row.line} |`),
    '', '## 原始证据', '',
    ...results.map((item) => `- ${item.app}：\`${relativeOrAbsolute(snapshot.workspacePath, item.path)}\`，SHA-256 \`${item.sha256}\``),
    '',
  ].join('\n');
}

const SECTIONS = ['上线变更', '上线验证', '回滚方案'];

function sourceRecord(app, suite, report) {
  return {
    name: app.name, commit: app.commit, changesDigest: app.changesDigest,
    tests: sha256(JSON.stringify(suite.sources)),
    coverage: sha256(JSON.stringify([report.sha256, report.mtimeMs])),
  };
}

async function verifyCurrentXml(snapshot, evidence, issues) {
  for (const app of snapshot.apps.filter((item) => /java/i.test(item.type))) {
    const last = evidence.sources.find((item) => item.name === app.name);
    try {
      const [suite, report] = await Promise.all([collectSurefire(app), collectJacoco(app)]);
      const current = sourceRecord(app, suite, report);
      if (!last || current.tests !== last.tests || current.coverage !== last.coverage) {
        issues.push(`${app.name} 测试或覆盖率 XML 已更新，请重新采集报告`);
      }
    } catch (error) {
      issues.push(error.message);
    }
  }
}

async function ensureChecklist(workspacePath) {
  const draft = [
    '# 上线清单', '', '[应用版本](../单元测试报告.md#应用版本)', '',
    ...SECTIONS.flatMap((title) => [`## ${title}`, '', '待确认', '']),
  ].join('\n');
  try {
    await fsp.writeFile(path.join(workspacePath, RELEASE_CHECKLIST), draft, { flag: 'wx' });
    return true;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    return false;
  }
}

async function readEvidence(workspacePath) {
  const file = path.join(workspacePath, EVIDENCE_FILE);
  return (await exists(file)) ? JSON.parse(await fsp.readFile(file, 'utf8')) : null;
}

async function checkWorkspace(workspacePath) {
  if (!(await exists(path.join(workspacePath, 'AGENTS.md'))) || !(await exists(path.join(workspacePath, '.workflow/workflow.json')))) {
    throw new Error('请选择有效的需求工作区');
  }
  for (const relative of ['.workflow', 'delivery', RELEASE_DIR, UNIT_TEST_REPORT, COVERAGE_REPORT, EVIDENCE_FILE]) {
    const file = path.join(workspacePath, relative);
    const stat = await fsp.lstat(file).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (stat?.isSymbolicLink()) throw new Error(`交付文件不能指向其他目录：${relative}`);
  }
  const workflow = await readWorkflowDefinition(workspacePath);
  if (workflow.version !== 4) throw new Error('旧版工作区请沿用原版工具交付。不会改写已有报告或上线配置。');
}

async function generateDeliveryArtifacts(workspacePathValue) {
  const workspacePath = normalizeUserPath(workspacePathValue);
  await checkWorkspace(workspacePath);
  const [snapshot, previous] = await Promise.all([deliverySnapshot(workspacePath), readEvidence(workspacePath)]);
  const tests = [];
  const coverage = [];
  const issues = [];
  const sources = [];
  const javaApps = snapshot.apps.filter((app) => /java/i.test(app.type || ''));
  if (!javaApps.length) throw new Error('未配置需要生成 JaCoCo 字节码覆盖率的 Java 应用');
  for (const app of javaApps) {
    const [suite, report] = await Promise.all([collectSurefire(app), collectJacoco(app)]);
    const { totals } = suite;
    if (totals.tests <= totals.skipped) issues.push(`${app.name} 没有实际执行的测试用例`);
    if (totals.failures || totals.errors) issues.push(`${app.name} 单元测试存在失败或错误`);
    const instruction = report.counters.INSTRUCTION;
    if (!instruction.covered && !instruction.missed) issues.push(`${app.name} 缺少可统计的字节码指令`);
    const source = sourceRecord(app, suite, report);
    const last = previous?.sources?.find((item) => item.name === app.name);
    if (last && (last.commit !== source.commit || last.changesDigest !== source.changesDigest)
        && (last.tests === source.tests || last.coverage === source.coverage)) {
      throw new Error(`${app.name} 代码已变化，请重跑相关测试并刷新 JaCoCo XML 后再采集`);
    }
    sources.push(source);
    tests.push(suite);
    coverage.push(report);
  }
  snapshot.evidenceAt = new Date(Math.max(...tests.flatMap((suite) => suite.sources.map((file) => file.mtimeMs)), ...coverage.map((file) => file.mtimeMs))).toISOString();
  const reports = {
    [UNIT_TEST_REPORT]: unitTestMarkdown(snapshot, tests, issues),
    [COVERAGE_REPORT]: coverageMarkdown(snapshot, coverage),
  };
  const evidence = { fingerprint: snapshot.fingerprint, sources, issues, reports: {} };
  await ensureDir(path.join(workspacePath, RELEASE_DIR));
  const draftCreated = await ensureChecklist(workspacePath);
  for (const [file, content] of Object.entries(reports)) {
    evidence.reports[file] = sha256(content);
    await fsp.writeFile(path.join(workspacePath, file), content);
  }
  await fsp.writeFile(path.join(workspacePath, EVIDENCE_FILE), JSON.stringify(evidence, null, 2) + '\n');
  return { snapshot, tests, coverage, draftCreated, issues, files: DELIVERY_FILES };
}

async function inspectRelease(workspacePath, issues) {
  const dir = path.join(workspacePath, RELEASE_DIR);
  const files = await walkFiles(dir, (file) => path.basename(file) !== '.gitkeep');
  const hashes = {};
  let checklist = '';
  for (const file of files.sort()) {
    const relative = relativeOrAbsolute(workspacePath, file);
    const content = await fsp.readFile(file);
    hashes[relative] = sha256(content);
    if (relative === RELEASE_CHECKLIST) checklist = content.toString('utf8');
  }
  if (!checklist.trim()) {
    issues.push(`缺少上线清单：${RELEASE_CHECKLIST}`);
    return hashes;
  }
  const sections = checklist.replace(/<!--[\s\S]*?-->/g, '').split(/^##\s+/m).slice(1);
  for (const title of SECTIONS) {
    const section = sections.find((text) => text.split('\n')[0].trim() === title);
    const body = section?.split('\n').slice(1).join('\n').trim();
    if (!body || !/[\p{L}\d]/u.test(body)) issues.push(`上线清单缺少内容：${title}`);
  }
  if (/待确认|待补充|\b(?:TODO|TBD)\b/i.test(sections.join('\n'))) issues.push('上线清单仍有待确认项');
  for (const [, link] of checklist.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
    if (/^[a-z]+:\/\//i.test(link)) continue;
    let localPath = link;
    try { localPath = decodeURIComponent(link); } catch { /* A literal percent sign is allowed in a file name. */ }
    const target = path.posix.join(RELEASE_DIR, localPath.replace(/\\/g, '/'));
    if (!hashes[target] && !DELIVERY_FILES.includes(target)) issues.push(`上线附件缺失或未放入上线准备目录：${link}`);
  }
  return hashes;
}

async function validateDeliveryArtifacts(workspacePathValue) {
  const workspacePath = normalizeUserPath(workspacePathValue);
  await checkWorkspace(workspacePath);
  const issues = [];
  const [snapshot, evidence, risks, releaseFiles] = await Promise.all([
    deliverySnapshot(workspacePath), readEvidence(workspacePath), riskSummary(workspacePath), inspectRelease(workspacePath, issues),
  ]);
  if (!evidence) issues.push('尚未采集单测和覆盖率报告');
  else {
    if (evidence.fingerprint !== snapshot.fingerprint) issues.push('代码指纹不匹配，请重测变更应用并重新采集报告');
    else await verifyCurrentXml(snapshot, evidence, issues);
    issues.push(...evidence.issues);
    for (const file of [UNIT_TEST_REPORT, COVERAGE_REPORT]) {
      const filePath = path.join(workspacePath, file);
      if (!(await exists(filePath))) issues.push(`缺少报告：${file}`);
      else if (sha256(await fsp.readFile(filePath)) !== evidence.reports[file]) issues.push(`报告已改动，请重新采集：${file}`);
    }
  }
  if (!risks.clear) issues.push(`交付前仍需处理的风险：${risks.unresolved.map((risk) => risk.id).join('、')}`);
  const releaseFingerprint = sha256(JSON.stringify({
    code: snapshot.fingerprint, reports: evidence?.reports, releaseFiles,
    decisions: risks.risks.filter((risk) => risk.status === 'approved'),
  }));
  return { status: issues.length ? 'blocked' : 'ready', issues, snapshot, releaseFingerprint, files: DELIVERY_FILES, attachments: Object.keys(releaseFiles).filter((file) => file !== RELEASE_CHECKLIST) };
}

module.exports = {
  UNIT_TEST_REPORT, COVERAGE_REPORT, RELEASE_CHECKLIST, EVIDENCE_FILE,
  deliverySnapshot, generateDeliveryArtifacts, validateDeliveryArtifacts,
};
