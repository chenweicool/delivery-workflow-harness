const path = require('path');
const { createHash } = require('crypto');

const AGENT_CONTRACTS = {
  delivery: {
    name: '交付 Agent',
    role: '按当前需求修改代码并验证。仅在用户要求交付时准备报告和上线清单。',
    sessionPolicy: '在本需求范围内持续开发，待确认事项只暂停相关操作。',
    requiredOutputs: [],
  },
};

function agentContractForStep(stepId) {
  return stepId === 'execute-delivery' ? { id: 'delivery', ...AGENT_CONTRACTS.delivery } : null;
}

function slugifySessionPart(value, fallback = 'session') {
  const slug = String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 42);
  if (!slug && value) return createHash('sha256').update(String(value)).digest('hex').slice(0, 12);
  return slug || fallback;
}

function workflowStepSequence(workflow) {
  return (workflow.units || []).flatMap((unit) => unit.steps || []).map((stepId) => ({ id: stepId, step: workflow.steps[stepId] })).filter((item) => item.step);
}

function findReturnStepId(workflow, stepId) {
  const sequence = workflowStepSequence(workflow);
  const currentIndex = sequence.findIndex((step) => step.id === stepId);
  const nextStep = currentIndex >= 0 ? sequence[currentIndex + 1] : null;
  return nextStep && nextStep.step.kind === 'manual' ? nextStep.id : stepId;
}

function agentSessionKey(unitId, stepId, taskId, agent) {
  return [slugifySessionPart(unitId || 'workspace'), slugifySessionPart(stepId || 'step'), slugifySessionPart(taskId || 'run'), agent === 'claude' ? 'claude' : 'codex'].join('|');
}

function buildAgentSessionName(workspacePath, unitId, stepId, taskId, agent) {
  const key = createHash('sha256').update(path.resolve(workspacePath)).digest('hex').slice(0, 10);
  return ['dw', key, slugifySessionPart(path.basename(workspacePath), 'workspace'), slugifySessionPart(unitId || stepId, 'run'), taskId ? slugifySessionPart(taskId, 'task') : '', agent === 'claude' ? 'claude' : 'codex'].filter(Boolean).join('-').slice(0, 120);
}

function findAgentSession(agentSessions, unitId, stepId, taskId, agent) {
  if (!agentSessions || !agentSessions.current) return null;
  return agentSessions.current[agentSessionKey(unitId, stepId, taskId, agent)] || null;
}

module.exports = { AGENT_CONTRACTS, agentContractForStep, findReturnStepId, agentSessionKey, buildAgentSessionName, findAgentSession };
