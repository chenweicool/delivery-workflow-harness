function createAgentPromptRuntime({ normalizeUserPath, readWorkflowDefinition, readWorkspaceConfig, riskSummary }) {
  async function buildAgentCollaborationPrompt(workspacePathValue, stepId, taskId, targetAgent, options = {}) {
    const workspacePath = normalizeUserPath(workspacePathValue);
    const workflow = await readWorkflowDefinition(workspacePath);
    if (workflow.steps[stepId]?.kind !== 'agent') throw new Error(`不是 Agent 步骤：${stepId}`);
    const config = await readWorkspaceConfig(workspacePath, { ensureSnapshots: false });
    const skills = (config.capabilities || []).filter((item) =>
      item.type === 'skill' && item.installed === true && item.enabled === true);
    const { unresolved, cancelled, approved } = await riskSummary(workspacePath);
    const rules = [...new Set([...config.rules, ...config.capabilities.filter((item) =>
      item.type === 'rule' && item.enabled).map((item) => item.path || item.name)])];
    return [
      `# ${targetAgent ? (targetAgent === 'claude' ? 'Claude Code' : 'Codex') : '当前需求'} · ${config.demandName}`,
      `需求目录 ${workspacePath}`,
      taskId && `当前工作项 ${taskId}`,
      options.instruction && `本次目标 ${options.instruction}`,
      '按 AGENTS.md 和用户当前目标直接工作。只处理本需求，保护已有改动。',
      '代码和自动化测试在应用仓库，需求材料在 input/，上下文在 context/，可选笔记在 workspace/，用例、冒烟和回放证据在 test/。',
      ...config.apps.filter((app) => !app.referenceOnly || app.featureBranch).map((app) => `- ${app.name} 工作树 ${app.worktreePath || 'apps/' + app.name}（${app.referenceOnly ? '参考源，只读' : '源仓库'} ${app.sourcePath}）`),
      config.domains.length && '参考应用与领域资料见 context/domain-summary.md。只改本需求的工作树。',
      rules.length && (rules.length > 3 ? '按改动范围查阅 .workflow/workspace.json 中 rules 列出的项目规则。' : `项目规则按改动范围查阅，入口 ${rules.join('、')}`),
      (approved || cancelled) && '原范围内沿用已有决定，已关闭的方案不再执行。可按需查看 dw risk list。',
      ...skills.map((item) => `- 已启用 Skill ${item.name || item.id} ${item.path || ''}`),
      ...unresolved.map((item) => `- 暂不执行 ${item.id}（${item.status}）${item.scope}。其他工作可继续。`),
      '选择相关验证，适合时测试先行。反馈改动、实测结果和未覆盖范围。',
      workflow.version >= 4 && '仅在明确要求准备交付时读取 .workflow/commands/execute-delivery.md 并整理 delivery/。发布由人确认。',
    ].filter(Boolean).join('\n');
  }

  return { buildAgentCollaborationPrompt };
}

module.exports = { createAgentPromptRuntime };
