#!/usr/bin/env node

const assert = require('assert/strict');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const tempRoot = path.join(os.tmpdir(), 'delivery-workflow-v4-api', `run-${Date.now()}`);
process.env.DELIVERY_WORKFLOW_DATA_DIR = path.join(tempRoot, '.data');

const { startServer, initWorkspace } = require(path.join(rootDir, 'console', 'server.js'));

async function requestJson(baseUrl, relativePath, options = {}) {
  const response = await fetch(`${baseUrl}${relativePath}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const data = await response.json();
  return { response, data };
}

async function main() {
  await fsp.mkdir(tempRoot, { recursive: true });
  const workspacePath = await initWorkspace('api-v4', tempRoot, '', {
    owner: { name: 'API', id: 'api' },
    url: 'https://example.internal/demand/api-v4',
    context: 'API regression',
  });
  const { server, url } = await startServer({ port: 0 });
  try {
    const indexResponse = await fetch(`${url}/`);
    assert.equal(indexResponse.status, 200);
    const indexHtml = await indexResponse.text();
    assert.match(indexHtml, /AI 开发工作台/);
    assert.match(indexHtml, /开发与验证/);
    assert.match(indexHtml, /交付与确认/);
    assert.match(indexHtml, /id="collectDeliveryBtn"/);
    assert.doesNotMatch(indexHtml, /回写进度|当前阶段命令|\.workflow\/commands\/README/);
    assert.doesNotMatch(indexHtml, /需求交付 Harness|Harness Client|绑定领域 Harness|保存 Harness 配置/);
    const controlPlaneResponse = await fetch(`${url}/control-plane.js`);
    assert.equal(controlPlaneResponse.status, 200);
    const controlPlaneJs = await controlPlaneResponse.text();
    assert.doesNotMatch(controlPlaneJs, /尚未添加 Harness|未关联领域 Harness|Harness 浏览器授权成功|保存 Harness 配置/);

    const status = await requestJson(url, `/api/workspace/status?workspacePath=${encodeURIComponent(workspacePath)}`);
    assert.equal(status.response.status, 200);
    assert.equal(status.data.workflow.version, 4);
    assert.equal(status.data.nextRecommendation.stepId, 'execute-delivery');

    const prompt = await requestJson(url, `/api/prompt?workspacePath=${encodeURIComponent(workspacePath)}&stepId=execute-delivery`);
    assert.equal(prompt.response.status, 200);
    assert.match(prompt.data.prompt, /test\//);
    assert.doesNotMatch(prompt.data.prompt, /dw done|dw delivery collect|dw next/);
    assert.doesNotMatch(controlPlaneJs, /dw done|release-config\.yaml/);
    await fsp.writeFile(path.join(workspacePath, 'test/测试说明.md'), 'optional');
    const created = await requestJson(url, '/api/workspaces/init', {
      method: 'POST',
      body: JSON.stringify({ demandName: '其他需求', outputRoot: tempRoot,
        demand: { owner: { name: 'Other' }, url: 'https://example.internal/demand/other' } }),
    });
    assert.equal(created.response.status, 200);
    const second = created.data.workspacePath;
    assert.deepEqual((await fsp.readdir(path.join(second, '.workflow'))).sort(), ['commands', 'workflow.json', 'workspace.json']);
    const handoff = await requestJson(url, '/api/agent/handoff', {
      method: 'POST', body: JSON.stringify({ workspacePath, taskId: '修正日期', instruction: '保留原始时区' }),
    });
    assert.deepEqual(handoff.data.requiredOutputs, []);
    assert.equal(handoff.data.deliveryOutputs.length, 3);
    assert.match(handoff.data.prompt, /修正日期/);
    assert.match(handoff.data.prompt, /保留原始时区/);
    const { buildInteractiveAgentCommand } = require('../console/lib/agent-launcher');
    const { buildAiAdjustmentPrompt } = require('../console/lib/agent-adjustment');
    const { buildAgentSessionName } = require('../console/lib/agents');
    assert.notEqual(buildAgentSessionName('需求一'), buildAgentSessionName('需求二'));
    assert.doesNotMatch(buildInteractiveAgentCommand('codex', handoff.data), /delivery-workflow done|progress\.md/);
    const adjustment = buildAiAdjustmentPrompt(handoff.data.prompt, '修复日期', [{ name: 'example', worktreePath: 'apps/example' }], '');
    assert.match(adjustment, /修复日期/);
    assert.doesNotMatch(adjustment, /tasks\/process|review\/process|dw done/);
    const report = await requestJson(url, '/api/risks/report', {
      method: 'POST',
      body: JSON.stringify({ workspacePath, type: 'api-contract', scope: 'public DTO', impact: 'consumer compatibility', rollback: 'restore prior DTO' }),
    });
    assert.equal(report.response.status, 200);
    assert.equal(report.data.id, 'R-001');
    assert.equal(report.data.status, 'waiting');

    const working = await requestJson(url, `/api/workspace/status?workspacePath=${encodeURIComponent(workspacePath)}`);
    assert.equal(working.data.nextRecommendation.status, 'ready');
    assert.equal(working.data.steps['execute-delivery'].blocked, false);
    assert.equal(working.data.risks.unresolved.length, 1);
    assert.match(working.data.nextRecommendation.advisories[0], /public DTO/);
    assert.equal(working.data.testFiles[0].path, 'test/测试说明.md');
    const other = await requestJson(url, `/api/workspace/status?workspacePath=${encodeURIComponent(second)}`);
    assert.equal(other.data.risks.total, 0);
    assert.deepEqual(other.data.testFiles, []);
    assert.deepEqual(other.data.nextRecommendation.advisories, []);
    assert.equal(other.data.nextRecommendation.stepId, 'execute-delivery');

    const decision = await requestJson(url, '/api/risks/decide', {
      method: 'POST',
      body: JSON.stringify({ workspacePath, riskId: 'R-001', action: 'approve', note: 'contract versioned', operator: 'API' }),
    });
    assert.equal(decision.response.status, 200);
    assert.equal(decision.data.status, 'approved');

    const risks = await requestJson(url, `/api/risks?workspacePath=${encodeURIComponent(workspacePath)}`);
    assert.equal(risks.data.clear, true);
    assert.equal(risks.data.approved, 1);

    const validation = await requestJson(url, '/api/delivery/validate', {
      method: 'POST', body: JSON.stringify({ workspacePath }),
    });
    assert.equal(validation.response.status, 500);
    assert.match(validation.data.error, /应用仓库/);
    const domain = path.join(tempRoot, 'domain');
    await fsp.mkdir(path.join(domain, 'recommended-skill'), { recursive: true });
    await fsp.writeFile(path.join(domain, '.module-manifest.yaml'), 'name: reference\nskill_paths:\n  - recommended-skill\nbound_repositories:\n  - name: reference-service\n    directory: .\n');
    const attached = await requestJson(url, '/api/workspace/domain-context', {
      method: 'POST', body: JSON.stringify({ workspacePath: second, domainRoot: domain }),
    });
    assert.equal(attached.response.status, 200);
    assert.deepEqual(attached.data.capabilities.skills, []);
    assert.equal(attached.data.config.apps[0].referenceOnly, true);
    const domainSummary = await fsp.readFile(path.join(second, 'context/domain-summary.md'), 'utf8');
    assert.match(domainSummary, /recommended-skill/);
    assert.doesNotMatch(domainSummary, /undefined/);
    const snapshot = await requestJson(url, `/api/agent/prompt?workspacePath=${encodeURIComponent(second)}&stepId=execute-delivery`);
    assert.doesNotMatch(snapshot.data.prompt, /recommended-skill|dw done/);
    console.log('API regression passed');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
