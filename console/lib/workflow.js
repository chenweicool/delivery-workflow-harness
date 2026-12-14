const fsp = require('fs/promises');
const path = require('path');
const { exists } = require('./fs-utils');

const template = require('../../templates/workspace/.workflow/workflow.json');
const { units: WORKFLOW_UNITS, steps: STEP_DEFINITIONS } = template;
const DELIVERY_FILES = STEP_DEFINITIONS['execute-delivery'].outputs;

function defaultWorkflowDefinition() {
  return { ...template, source: 'built-in' };
}

function normalizeWorkflowDefinition(raw = {}, source = 'custom') {
  const defaults = defaultWorkflowDefinition();
  const rawSteps = raw && raw.steps && typeof raw.steps === 'object' ? raw.steps : {};
  const steps = {};
  for (const [stepId, defaultStep] of Object.entries(defaults.steps)) {
    steps[stepId] = { ...defaultStep, ...(rawSteps[stepId] || {}) };
  }
  for (const [stepId, step] of Object.entries(rawSteps)) {
    if (!steps[stepId]) steps[stepId] = step;
  }
  const rawUnits = Array.isArray(raw.units) ? raw.units : defaults.units;
  const units = rawUnits
    .filter((unit) => unit && unit.id && Array.isArray(unit.steps))
    .map((unit) => ({
      ...unit,
      inputs: Array.isArray(unit.inputs) ? unit.inputs : [],
      outputs: Array.isArray(unit.outputs) ? unit.outputs : [],
      steps: unit.steps.filter((stepId) => steps[stepId]),
    }))
    .filter((unit) => unit.steps.length);
  return {
    version: Number(raw.version || defaults.version),
    description: String(raw.description || defaults.description),
    units: units.length ? units : defaults.units,
    steps,
    source,
  };
}

async function readWorkflowDefinition(workspacePath = '', options = {}) {
  const workflowDefinitionFile = options.workflowDefinitionFile || '.workflow/workflow.json';
  const templateDir = options.templateDir || '';
  const candidates = [
    workspacePath ? { path: path.join(workspacePath, workflowDefinitionFile), source: 'workspace' } : null,
    templateDir ? { path: path.join(templateDir, workflowDefinitionFile), source: 'template' } : null,
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (!(await exists(candidate.path))) continue;
    try {
      return normalizeWorkflowDefinition(JSON.parse(await fsp.readFile(candidate.path, 'utf8')), candidate.source);
    } catch (error) {
      throw new Error(`Workflow 定义不是合法 JSON 或结构无效：${candidate.path}；${error.message}`);
    }
  }
  return defaultWorkflowDefinition();
}

function workflowStepSequence(workflow) {
  const sequence = [];
  const seen = new Set();
  for (const unit of workflow.units || []) {
    for (const stepId of unit.steps || []) {
      if (seen.has(stepId)) continue;
      const definition = workflow.steps && workflow.steps[stepId] ? workflow.steps[stepId] : {};
      sequence.push({ id: stepId, title: definition.title || stepId, kind: definition.kind || '', unitId: unit.id, unitTitle: unit.title || unit.id });
      seen.add(stepId);
    }
  }
  return sequence;
}

function workflowUnitForStep(workflow, stepId) {
  return (workflow.units || []).find((unit) => (unit.steps || []).includes(stepId)) || null;
}

function workflowStepPosition(workflow, stepId) {
  const sequence = workflowStepSequence(workflow);
  const index = sequence.findIndex((step) => step.id === stepId);
  return { sequence, index, current: index >= 0 ? index + 1 : 0, total: sequence.length, currentStep: index >= 0 ? sequence[index] : null };
}

function progressMarkdown(workflow, existing = null) {
  const sequence = workflowStepSequence(workflow);
  const updatedAt = new Date().toISOString();
  const latest = existing && existing.latest ? existing.latest : {};
  const rows = sequence.map((step, index) => {
    const record = existing && existing.steps && existing.steps[step.id] ? existing.steps[step.id] : {};
    return `| ${index + 1} | ${step.id} | ${step.title} | ${record.status || 'pending'} | ${record.updatedAt || ''} | ${record.summary || ''} |`;
  });
  return [
    '# Workflow Progress', '', `updatedAt: ${updatedAt}`,
    latest.stepId ? `latestStep: ${latest.stepId}` : 'latestStep: ',
    latest.status ? `latestStatus: ${latest.status}` : 'latestStatus: ', '',
    '## 状态', '',
    '- pending：未开始', '- running：自主交付中', '- done：结果已形成', '- blocked：等待风险决策或外部输入', '- rejected：人工退回', '',
    '## 节点', '', '| No. | Step | Title | Status | Updated At | Summary |', '| --- | --- | --- | --- | --- | --- |', ...rows, '',
    '## 使用说明', '',
    '- 日常开发无需回写。风险仅暂停对应操作，交付状态以当前代码、报告和上线清单为准。',
    '- 不直接编辑本文件或 `.workflow/progress.json`。', '',
  ].join('\n');
}

module.exports = {
  DELIVERY_FILES,
  WORKFLOW_UNITS,
  STEP_DEFINITIONS,
  defaultWorkflowDefinition,
  normalizeWorkflowDefinition,
  readWorkflowDefinition,
  workflowStepSequence,
  workflowUnitForStep,
  workflowStepPosition,
  progressMarkdown,
};
