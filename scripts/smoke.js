#!/usr/bin/env node

const assert = require('assert/strict');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const cliPath = path.join(rootDir, 'bin', 'delivery-workflow.js');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'delivery-workflow-v4-smoke-'));
const demandName = `smoke-${Date.now()}`;
const workspacePath = path.join(tmpRoot, demandName);
const appPath = path.join(tmpRoot, 'sample-service');

function runCli(args, expected = '') {
  const result = spawnSync(process.execPath, [cliPath, ...args], {
    cwd: rootDir,
    encoding: 'utf8',
    env: { ...process.env, DELIVERY_WORKFLOW_DATA_DIR: path.join(tmpRoot, '.data') },
  });
  const output = [result.stdout, result.stderr].filter(Boolean).join('\n');
  if (result.status !== 0) throw new Error(`Command failed: dw ${args.join(' ')}\n${output}`);
  if (expected && !output.includes(expected)) throw new Error(`Expected "${expected}" in:\n${output}`);
  return output;
}

function runCliFailure(args, expected = '') {
  const result = spawnSync(process.execPath, [cliPath, ...args], {
    cwd: rootDir,
    encoding: 'utf8',
    env: { ...process.env, DELIVERY_WORKFLOW_DATA_DIR: path.join(tmpRoot, '.data') },
  });
  const output = [result.stdout, result.stderr].filter(Boolean).join('\n');
  if (result.status === 0) throw new Error(`Expected failure: dw ${args.join(' ')}`);
  if (expected && !output.includes(expected)) throw new Error(`Expected failure output "${expected}" in:\n${output}`);
  return output;
}

function runGit(args, cwd) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed:\n${result.stderr}`);
}

function assertFile(relativePath) {
  const filePath = path.join(workspacePath, relativePath);
  if (!fs.existsSync(filePath)) throw new Error(`Expected file: ${filePath}`);
}

async function createAppFixture() {
  await fsp.mkdir(path.join(appPath, 'src'), { recursive: true });
  await fsp.writeFile(path.join(appPath, 'src', 'App.java'), 'class App {}\n', 'utf8');
  await fsp.writeFile(path.join(appPath, '.gitignore'), 'target/\n');
  runGit(['init'], appPath);
  runGit(['config', 'user.name', 'Smoke'], appPath);
  runGit(['config', 'user.email', 'smoke@example.com'], appPath);
  runGit(['add', '.'], appPath);
  runGit(['commit', '-m', 'fixture'], appPath);
  await fsp.mkdir(path.join(appPath, 'target', 'surefire-reports'), { recursive: true });
  await fsp.mkdir(path.join(appPath, 'target', 'site', 'jacoco'), { recursive: true });
  await fsp.writeFile(path.join(appPath, 'target', 'surefire-reports', 'TEST-AppTest.xml'), '<testsuite name="AppTest" tests="4" failures="0" errors="0" skipped="1" time="0.125"></testsuite>\n', 'utf8');
  await fsp.writeFile(path.join(appPath, 'target', 'site', 'jacoco', 'jacoco.xml'), [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<report name="sample">',
    '<counter type="INSTRUCTION" missed="20" covered="80"/>',
    '<counter type="BRANCH" missed="3" covered="7"/>',
    '<counter type="LINE" missed="4" covered="16"/>',
    '</report>',
  ].join('\n'), 'utf8');
}

async function configureWorkspaceApp() {
  const configPath = path.join(workspacePath, '.workflow', 'workspace.json');
  const config = JSON.parse(await fsp.readFile(configPath, 'utf8'));
  config.apps = [{ name: 'sample-service', sourcePath: appPath, worktreePath: 'apps/sample-service', type: 'java-backend' }];
  config.appPaths = [{ name: 'sample-service', path: appPath }];
  await fsp.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
}

async function main() {
  await createAppFixture();
  runCli(['help'], 'Delivery Workflow V4');
  runCli(['help'], 'dw platform status');
  runCli(['platform', 'status'], '"enabled": false');
  runCli(['init', demandName, '--output-root', tmpRoot, '--owner', 'Smoke', '--demand-url', 'https://example.internal/demand/smoke'], 'Workspace created');
  assertFile('AGENTS.md');
  assertFile('.workflow/commands/execute-delivery.md');
  assertFile('.workflow/workflow.json');
  const agentsInstructions = await fsp.readFile(path.join(workspacePath, 'AGENTS.md'), 'utf8');
  const deliveryInstructions = await fsp.readFile(path.join(workspacePath, '.workflow', 'commands', 'execute-delivery.md'), 'utf8');
  assert.match(agentsInstructions, /test\/.*测试说明/);
  assert.doesNotMatch(agentsInstructions, /dw done|dw next|dw delivery collect/);
  assert.match(deliveryInstructions, /apollo.*\n.*rocketmq.*\n.*sql.*\n.*xxl-job/);
  assert.deepEqual((await fsp.readdir(workspacePath)).sort(), ['.workflow', 'AGENTS.md', 'CLAUDE.md', 'apps', 'context', 'delivery', 'input', 'test', 'workspace']);
  for (const dir of ['test', 'delivery', 'workspace']) assert.deepEqual(await fsp.readdir(path.join(workspacePath, dir)), []);
  const workflow = JSON.parse(await fsp.readFile(path.join(workspacePath, '.workflow', 'workflow.json'), 'utf8'));
  if (workflow.version !== 4 || Object.keys(workflow.steps).join(',') !== 'init-workspace,execute-delivery,manual-release') throw new Error('Expected V4 three-step workflow');
  await configureWorkspaceApp();

  const before = await fsp.readdir(path.join(workspacePath, '.workflow'));
  assert.deepEqual(before.sort(), ['commands', 'workflow.json', 'workspace.json']);
  const requestFile = path.join(tmpRoot, 'request.md');
  await fsp.writeFile(requestFile, '# Smoke requirement\n', 'utf8');
  runCli(['input', 'import', requestFile, '--workspace', workspacePath], 'input:');
  assertFile('input/source/request.md');
  assertFile('input/request.md');
  runCli(['next', '--workspace', workspacePath], 'step: execute-delivery');
  assert.deepEqual((await fsp.readdir(path.join(workspacePath, '.workflow'))).sort(), before);
  runCli(['handoff', '--workspace', workspacePath], 'step: execute-delivery');
  const handoff = await fsp.readFile(path.join(workspacePath, '.workflow', 'handoff', 'current.md'), 'utf8');
  assert.match(handoff, /test\//);
  assert.doesNotMatch(handoff, /dw done|dw next|dw delivery collect/);
  runCliFailure(['done', '--step', 'manual-release', '--workspace', workspacePath], '不是 Agent 步骤');
  const dw = (...args) => runCli([...args, '--workspace', workspacePath]);
  const fails = (expected, ...args) => runCliFailure([...args, '--workspace', workspacePath], expected);
  const collect = () => dw('delivery', 'collect');
  const validate = () => assert.match(dw('delivery', 'validate'), /delivery: ready/);
  const approve = () => assert.match(dw('release', 'approve', '--note', 'reviewed'), /release: approved/);
  const read = (file) => fsp.readFile(path.join(workspacePath, file), 'utf8');
  const write = (file, text) => fsp.writeFile(path.join(workspacePath, file), text);
  const next = () => dw('next');
  const reports = ['delivery/单元测试报告.md', 'delivery/字节码覆盖率报告.md'];
  const checklist = 'delivery/上线准备/上线清单.md';
  const sql = 'delivery/上线准备/sql/上线.sql';
  const approval = '.workflow/approvals/release.approved.json';
  const draft = '# 上线清单\n\n## 上线变更\n上线前在测试库执行[脚本](sql/上线.sql)，再部署 sample-service。\n\n## 上线验证\n检查查询结果为 1。\n\n## 回滚方案\n查询异常时回退上一版本。\n';
  const riskArgs = ['risk', 'report', '--type', 'financial', '--scope', 'old rule', '--impact', 'fee', '--rollback', 'restore'];
  runCli(['risk', 'report', '--type', 'database', '--scope', 'sample table', '--impact', 'schema change', '--rollback', 'revert migration', '--workspace', workspacePath], 'risk: R-001');
  runCli(['risk', 'list', '--workspace', workspacePath], 'R-001\twaiting');
  runCli(['risk', 'approve', 'R-001', '--note', 'fixture approved', '--workspace', workspacePath], 'status: approved');

  assert.match(dw(...riskArgs), /R-002/);
  assert.match(dw(...riskArgs), /R-002/);
  const active = next();
  assert.match(active, /ready:/);
  assert.match(active, /notice: R-002/);
  dw('risk', 'reject', 'R-002', '--note', 'abandoned');
  assert.match(next(), /ready: /);
  assert.match(collect(), /请补充上线清单/);
  reports.forEach(assertFile);
  assertFile(checklist);
  assert.equal(fs.existsSync(path.join(workspacePath, 'delivery/release-config.yaml')), false);
  assert.match(await read(reports[0]), /\| 4 \| 0 \| 0 \| 1 \|/);
  assert.ok((await read(reports[1])).includes('| sample-service | 80.00% | 70.00% | 80.00% |'));
  fails('待确认', 'delivery', 'validate');
  fails('R-002', 'release', 'approve');
  fails('未执行', 'risk', 'cancel', 'R-002', '--note', 'abandoned');
  fails('未执行', 'risk', 'cancel', 'R-002', '--not-executed', 'false', '--note', 'abandoned');
  dw('risk', 'cancel', 'R-002', '--not-executed', '--note', 'not executed');
  fails('不能重新批准', 'risk', 'approve', 'R-002', '--note', 'retry');
  const cancelled = JSON.parse(await read('.workflow/risks/R-002.json'));
  assert.equal(cancelled.decision.action, 'reject');
  assert.equal(cancelled.cancellation.notExecuted, true);
  await write(checklist, '## 上线变更\n仅部署应用\n## 上线验证\n验证导出\n');
  fails('回滚方案', 'delivery', 'validate');
  await write(checklist, draft);
  fails('附件缺失', 'delivery', 'validate');
  await fsp.mkdir(path.dirname(path.join(workspacePath, sql)), { recursive: true });
  await write(sql, 'SELECT 1;');
  collect();
  assert.equal(await read(checklist), draft);
  assert.equal(await read(sql), 'SELECT 1;');
  validate();
  assert.match(next(), /step: manual-release/);
  approve();
  assertFile(approval);
  const original = JSON.parse(await read(approval));
  const { submitCheckpoint } = require('../console/server');
  const releaseRequest = {
    workspacePath, stepId: 'manual-release', releaseFingerprint: original.releaseFingerprint, checklist: original.checklist,
  };
  await write('test/测试说明.md', '回放数据和预期结果');
  await write('workspace/技术方案.md', '可选');
  collect();
  assert.match(next(), /已确认发布/);
  assert.match(dw('handoff'), /step: execute-delivery/);
  await write(sql, 'SELECT 2;');
  await assert.rejects(submitCheckpoint(releaseRequest, 'approve'), { statusCode: 409 });
  assert.deepEqual(JSON.parse(await read(approval)), original);
  validate();
  assert.match(next(), /重新确认/);
  approve();
  const changed = JSON.parse(await read(approval));
  assert.equal(original.deliveryFingerprint, changed.deliveryFingerprint);
  assert.notEqual(original.releaseFingerprint, changed.releaseFingerprint);
  await write(checklist, draft.replace('结果为 1', '结果为 2'));
  assert.match(next(), /重新确认/);
  dw('release', 'reject', '--note', 'check rollback');
  assert.match(next(), /已退回/);
  approve();
  await write(reports[0], '手工通过');
  fails('报告已改动', 'delivery', 'validate');
  collect();
  runCli(['done', '--step', 'execute-delivery', '--summary', 'fixture ready', '--workspace', workspacePath], 'return: manual-release');
  await fsp.appendFile(path.join(appPath, 'src', 'App.java'), '// changed after approval\n', 'utf8');
  fails('代码指纹不匹配', 'delivery', 'validate');
  fails('重跑', 'delivery', 'collect');
  assert.match(next(), /ready: /);
  assert.match(next(), /step: execute-delivery/);
  const suite = path.join(appPath, 'target/surefire-reports/TEST-AppTest.xml');
  const coverage = path.join(appPath, 'target/site/jacoco/jacoco.xml');
  const originalTest = await fsp.readFile(suite, 'utf8');
  await fsp.writeFile(suite, originalTest.replace('failures="0"', 'failures="1"'));
  fails('重跑', 'delivery', 'collect');
  const now = new Date();
  await fsp.utimes(coverage, now, now);
  collect();
  fails('失败或错误', 'delivery', 'validate');
  await fsp.writeFile(suite, originalTest.replace('skipped="1"', 'skipped="4"'));
  collect();
  fails('没有实际执行', 'delivery', 'validate');
  await fsp.writeFile(suite, originalTest);
  collect();
  validate();
  assert.match(next(), /重新确认/);
  await fsp.writeFile(suite, originalTest.replace('failures="0"', 'failures="1"'));
  fails('XML 已更新', 'delivery', 'validate');
  fails('XML 已更新', 'release', 'approve');
  await fsp.writeFile(suite, originalTest);
  collect();
  validate();
  const extra = path.join(appPath, 'src', '中文路径', '新增.java');
  await fsp.mkdir(path.dirname(extra));
  await fsp.writeFile(extra, 'class Extra {}');
  const { deliverySnapshot } = require('../console/lib/delivery-artifacts');
  const snapshot = await deliverySnapshot(workspacePath);
  await fsp.writeFile(extra, 'class Extra { int x; }');
  assert.notEqual(snapshot.fingerprint, (await deliverySnapshot(workspacePath)).fingerprint);
  const legacy = 'delivery/release-config.yaml';
  await write(legacy, 'manual: retain');
  await write('.workflow/workflow.json', JSON.stringify({ ...workflow, version: 3 }));
  fails('旧版工作区', 'delivery', 'collect');
  assert.equal(await read(legacy), 'manual: retain');

  const workspaceConfig = JSON.parse(await fsp.readFile(path.join(workspacePath, '.workflow', 'workspace.json'), 'utf8'));
  const enabledSkills = (workspaceConfig.capabilities || []).filter((item) => item.type === 'skill' && item.enabled === true);
  if (enabledSkills.length) throw new Error('Workspace skills must not be enabled by default');
  console.log(`Smoke passed: ${workspacePath}`);
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
