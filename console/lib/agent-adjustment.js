function buildAiAdjustmentPrompt(context, instruction, targetApps, diffSummary) {
  const targets = targetApps.map((app) => `- ${app.name} · ${app.worktreePath}`);
  return [
    context,
    '## 本次调整', instruction,
    '## 本次允许修改的应用工作树', ...targets,
    '保留已有改动，只修改相关代码、测试和必要配置。未经授权不要提交、推送或发布。',
    diffSummary && '## 当前差异摘要', diffSummary,
  ].filter(Boolean).join('\n\n');
}

module.exports = { buildAiAdjustmentPrompt };
