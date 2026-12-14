const fsp = require('fs/promises');
const path = require('path');
const { EVIDENCE_FILE } = require('./delivery-artifacts');

function createWorkspaceStatusRuntime(deps) {
  const {
    normalizeUserPath,
    exists,
    readWorkspaceConfig,
    readWorkflowDefinition,
    readWorkflowProgress,
    getAppAccessStates,
    listFiles,
    pathExistsInWorkspace,
    getCheckpointState,
    readJsonFileIfExists,
    readAgentSessionIndex,
    workflowStepSequence,
    HANDOFF_FILE,
    HANDOFF_DONE_FILE,
    riskSummary,
    validateDeliveryArtifacts,
  } = deps;

  function buildNextRecommendation(workflow, steps, risks) {
    const sequence = workflowStepSequence(workflow);
    const next = sequence.find((step) => steps[step.id] && !steps[step.id].done);
    if (!next) return { status: 'done', title: '已确认发布', summary: '已记录人工决定，未执行发布。可继续修改本需求。', stepId: '', unitId: '', blockers: [] };
    const step = steps[next.id];
    const base = { stepId: next.id, unitId: next.unitId, blockers: [], advisories: [] };
    if (step.kind === 'local') {
      return { ...base, status: 'ready', title: '可继续开发', summary: '工作区指引有缺失，按当前目标继续。', advisories: step.validationIssues };
    }
    if (step.kind === 'manual') {
      const { status, staleReason, rejection } = step.checkpoint || {};
      return {
        ...base, status: 'waiting',
        title: status === 'stale' ? '上线内容有变化，请重新确认' : status === 'rejected' ? '已退回，可继续修改' : '可人工确认发布',
        summary: staleReason || rejection?.note || '请核对测试、覆盖率和上线准备。需要改动时直接继续开发。',
      };
    }
    const advisories = (risks?.unresolved || []).map((risk) =>
      `${risk.id} ${risk.status === 'rejected' ? '已拒绝' : '待决定'}，暂不执行「${risk.scope}」，其余工作可继续。`);
    for (const issue of step.validationIssues) {
      if (!issue.startsWith('交付前仍需处理的风险')) advisories.push(`交付前处理：${issue}`);
    }
    return {
      ...base, advisories, status: step.status === 'running' ? 'running' : 'ready',
      title: '继续开发与验证',
      summary: '按当前目标直接修改和验证，按需将用例或回放材料放入 test/。准备交付时再整理 delivery/。',
    };
  }

  async function getWorkspaceStatus(workspacePathValue) {
    const workspacePath = normalizeUserPath(workspacePathValue);
    if (!workspacePath) return { exists: false, message: '未选择 Workspace' };
    const workspaceExists = await exists(workspacePath);
    const isWorkspace = workspaceExists && await exists(path.join(workspacePath, 'AGENTS.md')) && await exists(path.join(workspacePath, '.workflow'));
    if (!isWorkspace) return { exists: workspaceExists, isWorkspace: false, workspacePath, message: '不是有效 Delivery Workflow Workspace' };
    const [config, workflow, inputFiles, artifactFiles, workFiles, testFiles, risks] = await Promise.all([
      readWorkspaceConfig(workspacePath, { ensureSnapshots: false }), readWorkflowDefinition(workspacePath),
      listFiles(workspacePath, 'input', 120), listFiles(workspacePath, 'delivery', 120),
      listFiles(workspacePath, 'workspace', 120), listFiles(workspacePath, 'test', 120), riskSummary(workspacePath),
    ]);
    const [workflowProgress, appAccessStates] = await Promise.all([
      readWorkflowProgress(workspacePath, workflow), getAppAccessStates(workspacePath, config),
    ]);
    const visible = (item) => item.type === 'file' && !item.path.endsWith('/.gitkeep');
    const materialInputFiles = inputFiles.filter(visible);
    const visibleArtifacts = [...artifactFiles, ...workFiles, ...testFiles].filter(visible);
    let deliveryValidation = { status: 'not-ready', issues: [] };
    if (workflow.version < 4) {
      deliveryValidation.issues.push('旧版工作区请沿用原版工具交付。');
    } else if (await pathExistsInWorkspace(workspacePath, EVIDENCE_FILE) || artifactFiles.some(visible)) {
      try { deliveryValidation = await validateDeliveryArtifacts(workspacePath); }
      catch (error) { deliveryValidation = { status: 'blocked', issues: [error.message] }; }
    }
    const steps = {};
    for (const [stepId, definition] of Object.entries(workflow.steps)) {
      const outputStatuses = [];
      for (const output of definition.outputs || []) outputStatuses.push({ path: output, exists: output.endsWith('/**') ? false : await pathExistsInWorkspace(workspacePath, output) });
      const outputsReady = outputStatuses.length > 0 && outputStatuses.every((item) => item.exists);
      const checkpoint = await getCheckpointState(workspacePath, definition, deliveryValidation);
      const progressRecord = workflowProgress.steps && workflowProgress.steps[stepId] || {};
      let status = String(progressRecord.status || 'pending').toLowerCase();
      const validationIssues = [];
      if (stepId === 'execute-delivery') {
        if (deliveryValidation.status === 'ready' && outputsReady) status = 'done';
        else if (status === 'done' || status === 'blocked') status = 'stale';
        validationIssues.push(...deliveryValidation.issues);
      } else if (checkpoint) {
        status = checkpoint.status === 'approved' ? 'done' : checkpoint.status;
        if (checkpoint.staleReason) validationIssues.push(checkpoint.staleReason);
      } else if (status === 'done' && !outputsReady) {
        validationIssues.push(`缺少必需产物：${outputStatuses.filter((item) => !item.exists).map((item) => item.path).join('、')}`);
      }
      steps[stepId] = {
        ...definition, id: stepId, status, summary: String(progressRecord.summary || ''),
        done: status === 'done' && validationIssues.length === 0,
        blocked: definition.kind === 'manual' && (deliveryValidation.status !== 'ready' || status === 'rejected'),
        blockedReasons: definition.kind === 'manual' ? [...deliveryValidation.issues, ...validationIssues] : [],
        outputsReady, validationIssues, outputStatuses, requirementStatuses: [], checkpoint,
      };
    }
    const units = workflow.units.map((unit) => {
      const unitSteps = unit.steps.map((stepId) => steps[stepId]).filter(Boolean);
      const doneCount = unitSteps.filter((step) => step.done).length;
      return { ...unit, status: doneCount === unitSteps.length ? 'done' : doneCount ? 'active' : 'idle', doneCount, stepCount: unitSteps.length };
    });
    const nextRecommendation = buildNextRecommendation(workflow, steps, risks);
    const handoffDone = await readJsonFileIfExists(workspacePath, HANDOFF_DONE_FILE);
    const handoffCurrentPath = path.join(workspacePath, HANDOFF_FILE);
    const handoffDonePath = path.join(workspacePath, HANDOFF_DONE_FILE);
    const handoffState = {
      currentFile: HANDOFF_FILE, doneFile: HANDOFF_DONE_FILE,
      hasCurrent: await exists(handoffCurrentPath), done: handoffDone?.status === 'done' && Boolean(steps[handoffDone.stepId]?.done), donePayload: handoffDone || null,
      currentModifiedAt: await exists(handoffCurrentPath) ? (await fsp.stat(handoffCurrentPath)).mtime.toISOString() : '',
      doneModifiedAt: await exists(handoffDonePath) ? (await fsp.stat(handoffDonePath)).mtime.toISOString() : '',
    };
    return {
      exists: true, isWorkspace: true, workspacePath, config, progress: workflowProgress,
      workflow: { version: workflow.version, source: workflow.source, description: workflow.description },
      prdFiles: inputFiles, inputFiles, materialPrdCount: materialInputFiles.length,
      testFiles: testFiles.filter(visible), workFiles: workFiles.filter(visible),
      artifactFiles: visibleArtifacts, allArtifactFiles: visibleArtifacts,
      appAccessStates, tasks: [], implementation: { requiredTaskIds: [], completedTaskIds: [], pendingTaskIds: [] },
      handoffState, agentSessions: await readAgentSessionIndex(workspacePath),
      nextRecommendation, mainlineRecommendation: nextRecommendation, independentActions: [],
      risks, deliveryValidation, units, steps, iteration: null, patchWork: { actions: [], activeCount: 0 }, baselineVerification: null,
    };
  }

  return { buildNextRecommendation, getWorkspaceStatus };
}

module.exports = { createWorkspaceStatusRuntime };
