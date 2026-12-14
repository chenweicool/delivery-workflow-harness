(function controlPlane() {
  const state = { workspacePath: '', status: null, gates: null, tools: {}, outputRoot: '', workspaces: [], domainSources: [], mcpServers: [], editingMcpIndex: -1, projectsExpanded: false, view: 'overview', settingsOpen: false, settingsView: 'general' };
  const $ = (selector) => document.querySelector(selector);
  const els = {
    message: $('#message'), startScreen: $('#startScreen'), workspaceScreen: $('#workspaceScreen'), settingsScreen: $('#settingsScreen'), workspaceBadge: $('#workspaceBadge'), pageTitle: $('#pageTitle'), returnWorkbenchBtn: $('#returnWorkbenchBtn'),
    demandName: $('#demandName'), demandUrl: $('#demandUrl'), demandContext: $('#demandContext'), demandOwnerName: $('#demandOwnerName'), demandOwnerId: $('#demandOwnerId'), outputRoot: $('#outputRoot'), domainRoot: $('#domainRoot'), domainSourceList: $('#domainSourceList'), addDomainSourceBtn: $('#addDomainSourceBtn'), perspective: $('#perspective'), initialPrdFiles: $('#initialPrdFiles'), feishuPrdUrl: $('#feishuPrdUrl'), feishuPrdHint: $('#feishuPrdHint'), chooseDomainBtn: $('#chooseDomainBtn'), chooseOutputRootBtn: $('#chooseOutputRootBtn'), createWorkspaceBtn: $('#createWorkspaceBtn'), newWorkspaceBtn: $('#newWorkspaceBtn'),
    nextTitle: $('#nextTitle'), nextDescription: $('#nextDescription'), nextCommandFile: $('#nextCommandFile'), copyActionBtn: $('#copyActionBtn'), overviewCards: $('#overviewCards'), developmentCards: $('#developmentCards'), deliveryResultCards: $('#deliveryResultCards'), domainCard: $('#domainCard'), capabilitiesCard: $('#capabilitiesCard'), prdCard: $('#prdCard'), gatesPanel: $('#gatesPanel'), deliveryPerspective: $('#deliveryPerspective'), deliveryBranchPattern: $('#deliveryBranchPattern'), deliveryApps: $('#deliveryApps'), saveDeliveryConfigBtn: $('#saveDeliveryConfigBtn'), openFolderBtn: $('#openFolderBtn'),
    sideProjectsRoot: $('#sideProjectsRoot'), sideProjectsList: $('#sideProjectsList'),
    globalConfigBtn: $('#globalConfigBtn'), checkUpdateBtn: $('#checkUpdateBtn'), updateIndicator: $('#updateIndicator'), globalWorkspaceRoot: $('#globalWorkspaceRoot'), globalSkills: $('#globalSkills'), globalRules: $('#globalRules'), globalNotes: $('#globalNotes'), mcpServerList: $('#mcpServerList'), addMcpServerBtn: $('#addMcpServerBtn'), mcpServerDialog: $('#mcpServerDialog'), mcpServerForm: $('#mcpServerForm'), mcpServerDialogTitle: $('#mcpServerDialogTitle'), mcpServerName: $('#mcpServerName'), mcpServerUrl: $('#mcpServerUrl'), mcpServerAuthType: $('#mcpServerAuthType'), mcpServerTokenRef: $('#mcpServerTokenRef'), mcpServerTokenRefField: $('#mcpServerTokenRefField'), closeMcpServerDialogBtn: $('#closeMcpServerDialogBtn'), cancelMcpServerBtn: $('#cancelMcpServerBtn'), deleteMcpServerBtn: $('#deleteMcpServerBtn'), feishuEnabled: $('#feishuEnabled'), feishuMode: $('#feishuMode'), feishuMcpServer: $('#feishuMcpServer'), feishuProxyBaseUrl: $('#feishuProxyBaseUrl'), feishuCliCommand: $('#feishuCliCommand'), feishuTokenRef: $('#feishuTokenRef'), chooseGlobalWorkspaceRootBtn: $('#chooseGlobalWorkspaceRootBtn'), saveGlobalConfigBtn: $('#saveGlobalConfigBtn'), harnessServerUrl: $('#harnessServerUrl'), harnessAuthorizeUrl: $('#harnessAuthorizeUrl'), harnessClientId: $('#harnessClientId'), harnessClientStatus: $('#harnessClientStatus'), saveHarnessConfigBtn: $('#saveHarnessConfigBtn'), loginHarnessClientBtn: $('#loginHarnessClientBtn'), logoutHarnessClientBtn: $('#logoutHarnessClientBtn'), submitHarnessReportBtn: $('#submitHarnessReportBtn'),
  };
  async function api(url, options = {}) { const response = await fetch(url, { ...options, headers: { ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...(options.headers || {}) } }); const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.error || `请求失败：${response.status}`); return data; }
  const escapeHtml = (value) => String(value || '').replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
  const normalizeList = (value) => Array.isArray(value) ? value.map((item) => String(item || '').trim()).filter(Boolean) : String(value || '').split(/\r?\n|,/).map((item) => item.trim()).filter(Boolean);
  function normalizeMcpServerForUi(entry) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const auth = entry.auth && typeof entry.auth === 'object' ? entry.auth : {};
      const tokenRef = String(entry.tokenRef || auth.tokenRef || '').replace(/^env:/, '').trim();
      return {
        name: String(entry.name || entry.id || '').trim(),
        url: String(entry.url || entry.endpoint || entry.value || '').trim(),
        authType: String(entry.authType || auth.type || (tokenRef ? 'bearerEnv' : 'none')).trim() || 'none',
        tokenRef,
      };
    }
    const value = String(entry || '').trim();
    if (!value) return null;
    if (value.startsWith('{')) {
      try { return normalizeMcpServerForUi(JSON.parse(value)); } catch { return null; }
    }
    if (/^https?:\/\//i.test(value)) return { name: '', url: value, authType: 'none', tokenRef: '' };
    const named = value.match(/^([^=\s]+)\s*=\s*(https?:\/\/\S+)$/i) || value.match(/^(\S+)\s+(https?:\/\/\S+)$/i);
    return named ? { name: named[1].trim(), url: named[2].trim(), authType: 'none', tokenRef: '' } : null;
  }
  function mcpServerPayload(server) {
    const payload = { name: server.name, url: server.url };
    if (server.authType === 'bearerEnv') payload.auth = { type: 'bearerEnv', tokenRef: server.tokenRef };
    return payload;
  }
  function refreshFeishuMcpOptions(preferredValue) {
    if (!els.feishuMcpServer) return;
    const selected = preferredValue === undefined ? els.feishuMcpServer.value : String(preferredValue || '');
    const namedServers = state.mcpServers.filter((server) => server.name);
    els.feishuMcpServer.innerHTML = '<option value="">自动选择首个 MCP 服务</option>' + namedServers.map((server) => `<option value="${escapeHtml(server.name)}">${escapeHtml(server.name)}</option>`).join('');
    if (selected && !namedServers.some((server) => server.name === selected)) els.feishuMcpServer.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(selected)}">${escapeHtml(selected)}（未登记）</option>`);
    els.feishuMcpServer.value = selected;
  }
  function renderMcpServers() {
    if (!els.mcpServerList) return;
    els.mcpServerList.innerHTML = state.mcpServers.length
      ? state.mcpServers.map((server, index) => `<article class="mcp-server-card"><div><div class="mcp-server-card-header"><strong>${escapeHtml(server.name || '未命名服务')}</strong><span class="mcp-auth-badge ${server.authType === 'bearerEnv' ? 'secured' : ''}">${server.authType === 'bearerEnv' ? 'Bearer 环境变量' : '无需授权'}</span></div><code>${escapeHtml(server.url)}</code></div><button type="button" data-edit-mcp-server="${index}">编辑</button></article>`).join('')
      : '<div class="mcp-server-empty"><div><strong>尚未添加 MCP 服务</strong><p>MCP 是可选能力，需要飞书自动导入时再添加即可。</p></div></div>';
    els.mcpServerList.querySelectorAll('[data-edit-mcp-server]').forEach((button) => button.addEventListener('click', () => openMcpServerDialog(Number(button.dataset.editMcpServer))));
    refreshFeishuMcpOptions();
  }
  function updateMcpAuthVisibility() {
    const secured = els.mcpServerAuthType && els.mcpServerAuthType.value === 'bearerEnv';
    if (els.mcpServerTokenRefField) els.mcpServerTokenRefField.classList.toggle('hidden', !secured);
    if (els.mcpServerTokenRef) els.mcpServerTokenRef.required = secured;
  }
  function openMcpServerDialog(index = -1) {
    const server = index >= 0 ? state.mcpServers[index] : null;
    state.editingMcpIndex = server ? index : -1;
    els.mcpServerDialogTitle.textContent = server ? '编辑 MCP 服务' : '添加 MCP 服务';
    els.mcpServerName.value = server ? server.name : '';
    els.mcpServerUrl.value = server ? server.url : '';
    els.mcpServerAuthType.value = server ? server.authType : 'none';
    els.mcpServerTokenRef.value = server ? server.tokenRef : '';
    els.deleteMcpServerBtn.classList.toggle('hidden', !server);
    updateMcpAuthVisibility();
    els.mcpServerDialog.showModal();
    els.mcpServerName.focus();
  }
  function closeMcpServerDialog() { if (els.mcpServerDialog.open) els.mcpServerDialog.close(); }
  function saveMcpServerFromDialog() {
    const server = {
      name: els.mcpServerName.value.trim(),
      url: els.mcpServerUrl.value.trim(),
      authType: els.mcpServerAuthType.value,
      tokenRef: els.mcpServerTokenRef.value.replace(/^env:/, '').trim(),
    };
    if (!server.name) throw new Error('请填写 MCP 服务名称。');
    try { const url = new URL(server.url); if (!['http:', 'https:'].includes(url.protocol)) throw new Error(); } catch { throw new Error('MCP 地址必须是合法的 HTTP/HTTPS URL。'); }
    if (server.authType === 'bearerEnv' && !server.tokenRef) throw new Error('请填写 Token 环境变量名。');
    const duplicateIndex = state.mcpServers.findIndex((item, index) => item.name === server.name && index !== state.editingMcpIndex);
    if (duplicateIndex >= 0) throw new Error(`MCP 服务名称已存在：${server.name}`);
    if (state.editingMcpIndex >= 0) state.mcpServers.splice(state.editingMcpIndex, 1, server); else state.mcpServers.push(server);
    closeMcpServerDialog();
    renderMcpServers();
    message('MCP 服务已更新，请点击页面底部“保存设置”完成持久化。');
  }
  function deleteEditingMcpServer() {
    if (state.editingMcpIndex < 0) return;
    const server = state.mcpServers[state.editingMcpIndex];
    if (!window.confirm(`确认移除 MCP 服务“${server.name || server.url}”？`)) return;
    state.mcpServers.splice(state.editingMcpIndex, 1);
    if (els.feishuMcpServer.value === server.name) els.feishuMcpServer.value = '';
    closeMcpServerDialog();
    renderMcpServers();
    message('MCP 服务已移除，请点击页面底部“保存设置”完成持久化。');
  }
  function renderFeishuPrdHint() {
    if (!els.feishuPrdHint) return;
    const value = els.feishuPrdUrl.value.trim();
    const detected = isFeishuLink(value);
    els.feishuPrdHint.classList.toggle('detected', detected);
    els.feishuPrdHint.innerHTML = detected
      ? '<strong>已识别飞书需求链接</strong><span>创建 Workspace 后会使用“工作台设置 → 飞书”中选择的连接自动导入。</span>'
      : value
        ? '<strong>飞书需求链接格式不正确</strong><span>请填写飞书或 Lark 的 docx/wiki 文档地址。</span>'
        : '<strong>独立的需求来源</strong><span>这里只填写飞书 docx/wiki 文档地址，不会覆盖需求追溯链接。</span>';
  }
  const basename = (value) => { const parts = String(value || '').replace(/\\/g, '/').split('/').filter(Boolean); return parts[parts.length - 1] || value; };
  function message(text, type = '') { els.message.textContent = text; els.message.className = `message ${type}`.trim(); els.message.classList.toggle('hidden', !text); }
  function setLoading(button, loading, text) { if (!button) return; button.disabled = loading; button.textContent = loading ? text : button.dataset.idle || button.textContent; }
  function domainContext() { const config = state.status && state.status.config ? state.status.config : {}; return config.domainContext && config.domainContext.root ? { ...config.domainContext, ...(config.domain || {}) } : (config.domain || {}); }
  function unique(items) { return Array.from(new Set(items.filter(Boolean))); }
  function collectDomainSources() { return unique([...state.domainSources, ...normalizeList(els.domainRoot.value)]); }
  function renderDomainSources() { if (!els.domainSourceList) return; els.domainSourceList.innerHTML = state.domainSources.length ? state.domainSources.map((source, index) => `<div class="domain-source"><span class="badge ${index ? 'muted' : ''}">${index ? '参考' : '主'}</span><code>${escapeHtml(source)}</code><button type="button" data-remove-domain-source="${index}">移除</button></div>`).join('') : '<span class="domain-source-empty">尚未添加领域上下文</span>'; els.domainSourceList.querySelectorAll('[data-remove-domain-source]').forEach((button) => button.addEventListener('click', () => { state.domainSources.splice(Number(button.dataset.removeDomainSource), 1); renderDomainSources(); })); }
  function addDomainSource() { const additions = normalizeList(els.domainRoot.value); if (!additions.length) throw new Error('请输入本地领域资料目录或 Git 地址。'); state.domainSources = unique([...state.domainSources, ...additions]); els.domainRoot.value = ''; renderDomainSources(); }
  async function chooseDirectory(input, title) { const data = await api('/api/system/select-directory', { method: 'POST', body: JSON.stringify({ initialPath: input.value.trim(), title }) }); if (data.path) input.value = data.path; }
  async function loadGlobalConfig() { const data = await api('/api/tools/config'); state.tools = data.tools || {}; updateGlobalSummary(); }
  function updateGlobalSummary() { els.sideProjectsRoot.textContent = state.outputRoot || state.tools.workspaceRoot || '尚未配置'; }
  async function persistDefaultRoot(root) { const outputRoot = root.trim(); if (!outputRoot) throw new Error('请选择项目目录'); const current = await api('/api/state'); await api('/api/state', { method: 'POST', body: JSON.stringify({ ...current, outputRoot }) }); state.outputRoot = outputRoot; els.outputRoot.value = outputRoot; updateGlobalSummary(); }
  async function uploadPrd(files) { if (!files || !files.length) return; const form = new FormData(); form.append('workspacePath', state.workspacePath); form.append('targetSubdir', ''); Array.from(files).forEach((file) => form.append('files', file)); await api('/api/workspace/upload-prd', { method: 'POST', body: form }); }
  function isFeishuLink(value) { try { const url = new URL(String(value || '').trim()); return /(^|\.)feishu\.cn$|(^|\.)larksuite\.com$/.test(url.hostname.toLowerCase()); } catch { return false; } }
  async function importFeishuLink(link) { return api('/api/workspace/import-feishu-prd', { method: 'POST', body: JSON.stringify({ workspacePath: state.workspacePath, links: [link] }) }); }
  async function createWorkspace() { const demandName = els.demandName.value.trim(); const demandUrl = els.demandUrl.value.trim(); const demandContext = els.demandContext.value.trim(); const feishuPrdUrl = els.feishuPrdUrl.value.trim(); const ownerName = els.demandOwnerName.value.trim(); const ownerId = els.demandOwnerId.value.trim(); const outputRoot = els.outputRoot.value.trim(); const domainRoots = collectDomainSources(); const perspective = els.perspective ? els.perspective.value : 'backend'; if (!demandName || !demandUrl || !ownerName || !outputRoot) throw new Error('请填写需求名称、需求链接、负责人和项目目录。'); if (feishuPrdUrl && !isFeishuLink(feishuPrdUrl)) throw new Error('飞书 PRD 链接必须是有效的飞书或 Lark 文档地址。'); const button = els.createWorkspaceBtn; button.dataset.idle = '创建需求 Workspace'; setLoading(button, true, '创建中…'); try { const result = await api('/api/workspaces/init', { method: 'POST', body: JSON.stringify({ demandName, outputRoot, domainRoots, perspective, demand: { url: demandUrl, context: demandContext, owner: { name: ownerName, id: ownerId } } }) }); state.workspacePath = result.workspacePath; await uploadPrd(els.initialPrdFiles.files); let feishuImport = null; if (feishuPrdUrl) { try { feishuImport = await importFeishuLink(feishuPrdUrl); } catch (error) { feishuImport = { failed: [{ error: error.message }] }; } } await loadWorkspace(); const domainCount = result.domains ? result.domains.length : domainRoots.length; const contextSummary = domainCount ? `已关联 ${domainCount} 个领域上下文` : '未关联领域上下文（可后续补充）'; if (feishuImport && feishuImport.failed && feishuImport.failed.length) message(`需求 Workspace 已创建，${contextSummary}；飞书 PRD 读取失败：${feishuImport.failed[0].error}`, 'error'); else if (feishuImport && feishuImport.imported && feishuImport.imported.length) message(`需求 Workspace 已创建，${contextSummary}；飞书 PRD 已导入。`, 'success'); else message(`需求 Workspace 已创建，${contextSummary}。`); } finally { setLoading(button, false); } }
  async function loadWorkspace() {
    const workspace = state.workspacePath;
    if (!workspace) return;
    const status = await api(`/api/workspace/status?workspacePath=${encodeURIComponent(workspace)}`);
    if (workspace !== state.workspacePath) return;
    if (!status.isWorkspace) throw new Error(status.message || '不是有效 Workspace');
    state.status = status;
    state.gates = null;
    await loadSidebarWorkspaces();
    if (workspace === state.workspacePath) {
      const query = new URLSearchParams({ workspace });
      window.history.replaceState(null, '', `?${query}`);
      render();
    }
  }
  async function uploadExistingPrd() { const input = $('#prdFiles'); await uploadPrd(input && input.files); await loadWorkspace(); message('需求材料已导入本次 Workspace。'); }
  async function releaseAction(action) {
    if (state.workspacePath !== state.status.workspacePath) throw new Error('正在切换需求，请稍后再试。');
    const checklist = Array.from(els.gatesPanel.querySelectorAll('[data-release-check]'))
      .map((input) => ({ id: input.dataset.releaseCheck, checked: input.checked }));
    const note = els.gatesPanel.querySelector('[data-release-note]')?.value.trim();
    await api(`/api/checkpoint/${action}`, { method: 'POST', body: JSON.stringify({
      workspacePath: state.workspacePath, stepId: 'manual-release', note, checklist,
      releaseFingerprint: state.status.deliveryValidation.releaseFingerprint, revision: state.status.progress.revision,
    }) });
    await loadWorkspace();
    message(action === 'approve' ? '已记录人工确认，未执行发布。' : '已退回当前交付结果。');
  }
  async function riskAction(riskId, action) {
    if (state.workspacePath !== state.status.workspacePath) throw new Error('正在切换需求，请稍后再试。');
    const note = els.developmentCards.querySelector(`[data-risk-note="${CSS.escape(riskId)}"]`)?.value.trim();
    if (!note) throw new Error('请填写决定或关闭原因。');
    const notExecuted = action === 'cancel' && window.confirm(`确认 ${riskId} 对应的方案已放弃且从未执行？关闭后保留原决定。`);
    if (action === 'cancel' && !notExecuted) return;
    await api('/api/risks/decide', { method: 'POST', body: JSON.stringify({ workspacePath: state.workspacePath, riskId, action, note, notExecuted }) });
    await loadWorkspace();
    message(`风险 ${riskId} 已${({ approve: '批准', reject: '拒绝', cancel: '关闭' })[action]}。`);
  }
  async function openFolder() { await api('/api/workspace/open-folder', { method: 'POST', body: JSON.stringify({ workspacePath: state.workspacePath }) }); }
  async function openWorkspacePath(relativePath) { await api('/api/workspace/open-path', { method: 'POST', body: JSON.stringify({ workspacePath: state.workspacePath, path: relativePath }) }); }
  async function openConfiguredFolder(type, appName = '') { await api(`/api/workspace/open-${type}-folder`, { method: 'POST', body: JSON.stringify({ workspacePath: state.workspacePath, appName }) }); }
  async function completeDeliveryReport() { if (!window.confirm('确认该需求已完成并生成统计报告？生成后将固定完成时间。')) return; const result = await api('/api/workspace/delivery-report/complete', { method: 'POST', body: JSON.stringify({ workspacePath: state.workspacePath }) }); await loadWorkspace(); const reportMessage = result.created ? '交付完成报告已生成。' : '交付完成报告已存在。'; const submission = result.submission || {}; const submissionMessage = submission.status === 'submitted' && submission.receiptFile ? '已推送远端智审平台，回执已保存。' : submission.status === 'authorization-required' ? '请在“工作台设置 → 平台同步”完成浏览器授权后重试上报。' : submission.status === 'failed' ? `远端智审平台上报失败：${submission.error || '请稍后重试。'}` : '远端智审平台尚未配置或未产生回执。'; message(`${reportMessage}${submissionMessage}`, submission.status === 'failed' ? 'error' : 'success'); }
  function formatHarnessStatus(status) { if (!status || !status.enabled) return '尚未配置报告接收地址。'; if (status.authorizationStatus === 'authorized') { const expiry = status.accessTokenExpiresAt ? new Date(status.accessTokenExpiresAt).toLocaleString() : ''; return `已授权${expiry ? `，令牌有效至 ${expiry}` : ''}。令牌不会显示在页面中。`; } if (status.authorizationStatus === 'expired') return '浏览器授权已过期，请重新登录授权。'; return '已配置，尚未完成浏览器授权。'; }
  async function refreshHarnessClientStatus() { const status = await api('/api/harness-client/status'); if (status.serverUrl) els.harnessServerUrl.value = status.serverUrl; if (status.authorizeUrl) els.harnessAuthorizeUrl.value = status.authorizeUrl; if (status.clientId) els.harnessClientId.value = status.clientId; els.harnessClientStatus.textContent = formatHarnessStatus(status); return status; }
  async function saveHarnessConfig() { const button = els.saveHarnessConfigBtn; button.dataset.idle = '保存平台配置'; setLoading(button, true, '保存中…'); try { const status = await api('/api/harness-client/configure', { method: 'POST', body: JSON.stringify({ serverUrl: els.harnessServerUrl.value.trim(), authorizeUrl: els.harnessAuthorizeUrl.value.trim(), clientId: els.harnessClientId.value.trim() }) }); els.harnessClientStatus.textContent = formatHarnessStatus(status); await loadGlobalConfig(); return status; } finally { setLoading(button, false); } }
  async function waitForHarnessAuthorization() { const deadline = Date.now() + 5 * 60 * 1000; while (Date.now() < deadline) { await new Promise((resolve) => window.setTimeout(resolve, 1000)); const status = await refreshHarnessClientStatus(); if (status.authorizationStatus === 'authorized') return status; } throw new Error('浏览器授权超时，请重新发起授权。'); }
  async function loginHarnessClient() { const authorizationWindow = window.open('', 'harness-browser-authorization'); const button = els.loginHarnessClientBtn; button.dataset.idle = '浏览器登录授权'; setLoading(button, true, '准备授权页…'); try { await saveHarnessConfig(); const pending = await api('/api/harness-client/login', { method: 'POST', body: '{}' }); if (authorizationWindow && !authorizationWindow.closed) { try { authorizationWindow.opener = null; } catch {} authorizationWindow.location.replace(pending.authorizationUrl); } else { window.location.assign(pending.authorizationUrl); return; } setLoading(button, true, '等待浏览器授权…'); await waitForHarnessAuthorization(); message('平台浏览器授权成功，后续完成需求将自动上报。'); } catch (error) { if (authorizationWindow && !authorizationWindow.closed) authorizationWindow.close(); throw error; } finally { setLoading(button, false); } }
  async function logoutHarnessClient() { const button = els.logoutHarnessClientBtn; button.dataset.idle = '退出本机授权'; setLoading(button, true, '退出中…'); try { await api('/api/harness-client/logout', { method: 'POST', body: '{}' }); await refreshHarnessClientStatus(); message('本机平台授权已清除。'); } finally { setLoading(button, false); } }
  async function submitHarnessReport() { if (!state.workspacePath) throw new Error('请先选择一个需求 Workspace。'); const button = els.submitHarnessReportBtn; button.dataset.idle = '上报当前报告'; setLoading(button, true, '上报中…'); try { const result = await api('/api/workspace/delivery-report/submit', { method: 'POST', body: JSON.stringify({ workspacePath: state.workspacePath }) }); if (result.status === 'submitted' && result.receiptFile) message('当前交付报告已推送远端智审平台，回执已保存。'); else if (result.status === 'authorization-required') message('请先完成浏览器授权，再重试上报。', 'error'); else if (result.status === 'not-found') message('当前 Workspace 尚未生成交付报告。', 'error'); else message(`上报未完成：${result.error || result.status || '未产生回执'}`, 'error'); } finally { setLoading(button, false); } }
  function deliveryFiles() {
    return (state.status.steps['manual-release']?.checkpoint?.reviewFiles || []).map((file) => file.path);
  }
  function renderNext() {
    const action = state.status.nextRecommendation || {};
    els.nextTitle.textContent = action.title || '继续开发与验证';
    els.nextDescription.textContent = [action.summary, ...(action.advisories || []), ...(action.blockers || [])].filter(Boolean).join('\n');
    els.nextCommandFile.textContent = action.stepId === 'manual-release' ? (deliveryFiles()[2] || 'delivery/') : 'AGENTS.md';
  }

  async function copyActionInstruction() {
    const workspace = state.workspacePath;
    const { prompt } = await api(`/api/agent/prompt?stepId=execute-delivery&workspacePath=${encodeURIComponent(workspace)}`);
    if (workspace !== state.workspacePath) return;
    await navigator.clipboard.writeText(prompt);
    message('已复制需求上下文，粘贴到 Agent 后补充本次目标即可。');
  }
  function capabilityChips(items, type = '') { return items.length ? `<div class="capability-list">${items.map((item) => `<span class="capability-item ${type}">${escapeHtml(basename(item))}</span>`).join('')}</div>` : '<span class="capability-empty">无</span>'; }
  function renderDomainCard() { const domain = domainContext(); if (!domain.root) { els.domainCard.innerHTML = '<h3>未关联领域上下文</h3><p>领域资料是可选增强项。直接使用需求材料和当前代码即可。</p>'; return; } const domains = (state.status.config && state.status.config.domains) || [domain]; const repos = domain.codeRepositories || []; const local = repos.filter((repo) => repo.sourceExists).map((repo) => repo.name); const linked = domains.map((item) => `<li><strong>${escapeHtml(item.name || item.id || basename(item.root))}</strong>${item.root === domain.root ? '（主）' : '（参考）'}<br><small>${escapeHtml(item.root || '')}</small><br><small>版本 ${escapeHtml(String(item.revision || 'unversioned').slice(0, 12))} · 代码入口 ${(item.codeRepositories || []).length}</small></li>`).join(''); els.domainCard.innerHTML = `<h3>主领域：${escapeHtml(domain.name || domain.id || basename(domain.root))}</h3><p class="path">${escapeHtml(domain.root)}</p><span class="badge">版本 ${escapeHtml(String(domain.revision || 'unversioned').slice(0, 12))}</span><div class="capability-group"><strong>已关联领域上下文 · ${domains.length}</strong><ul>${linked}</ul></div><div class="capability-group"><strong>主领域资料</strong><p>白皮书 ${(domain.productDocuments || []).length} · 领域记忆 ${(domain.memoryDocuments || []).length} · 代码入口 ${repos.length}${local.length ? ` · 本地代码 ${local.length}` : ''}</p></div><div class="card-actions"><button data-open-configured-folder="domain" type="button">打开主领域目录</button></div>`; bindConfiguredFolderActions(els.domainCard); }
  function renderCapabilitiesCard() {
    const config = state.status.config || {};
    const skills = (config.capabilities || []).filter((item) => item.type === 'skill' && item.installed && item.enabled)
      .map((item) => item.name || item.id || item.path);
    const rules = unique([...(domainContext().rules || []), ...(config.rules || [])].map((item) =>
      typeof item === 'string' ? item : item.name || item.path || item.relativePath).filter(Boolean));
    els.capabilitiesCard.innerHTML = `<h3>已启用的能力</h3><p>推荐的 Skill 需显式安装并启用。</p>
      <div class="capability-group"><strong>Skills · ${skills.length}</strong>${capabilityChips(skills)}</div>
      <div class="capability-group"><strong>Rules · ${rules.length}</strong>${capabilityChips(rules, 'rule')}</div>`;
  }
  function workspaceFeishuPrdUrl() { const config = state.status && state.status.config ? state.status.config : {}; const explicit = Array.isArray(config.feishuDocs) ? config.feishuDocs.find((item) => isFeishuLink(item)) : ''; const legacyDemandUrl = config.demand && isFeishuLink(config.demand.url) ? config.demand.url : ''; return explicit || legacyDemandUrl || ''; }
  async function importWorkspaceFeishuPrd() { const feishuPrdUrl = workspaceFeishuPrdUrl(); if (!feishuPrdUrl) throw new Error('当前 Workspace 未配置飞书需求链接。'); const result = await importFeishuLink(feishuPrdUrl); await loadWorkspace(); if (result.failed && result.failed.length) throw new Error(result.failed[0].error || '飞书需求读取失败'); message('飞书需求已读取到 input/request.md。', 'success'); }
  function renderPrdCard() { const files = state.status.inputFiles || state.status.prdFiles || []; const count = state.status.materialPrdCount || 0; const demandContext = String((state.status.config.demand && state.status.config.demand.context) || '').trim(); const contextPreview = demandContext ? `${demandContext.slice(0, 240)}${demandContext.length > 240 ? '…' : ''}` : '创建时未填写补充上下文，可直接编辑 context/demand-context.md。'; const feishuPrdUrl = workspaceFeishuPrdUrl(); const feishuAction = feishuPrdUrl ? '<button id="importFeishuPrdBtn" type="button">重新读取飞书需求</button>' : ''; els.prdCard.innerHTML = `<h3>输入与上下文</h3><div class="capability-group"><strong>补充上下文</strong><p>${escapeHtml(contextPreview)}</p></div><div class="capability-group"><strong>${count ? `已导入 ${count} 份需求材料` : '尚未导入需求材料'}</strong><p>${count ? escapeHtml(files.filter((file) => file.type === 'file').map((file) => file.path).slice(0, 3).join('、')) : '可导入 Markdown、Word 或其他需求材料；简单修改也可直接用补充上下文。'}</p></div><label><span>追加本地材料</span><input id="prdFiles" type="file" multiple /></label><div class="card-actions"><button id="uploadPrdBtn" class="primary" type="button">导入材料</button>${feishuAction}<button data-open-workspace-path="context/demand-context.md" type="button">查看补充上下文</button><button data-open-workspace-path="input/source" type="button">打开输入目录</button></div>`; $('#uploadPrdBtn').addEventListener('click', () => uploadExistingPrd().catch((error) => message(error.message, 'error'))); const importButton = $('#importFeishuPrdBtn'); if (importButton) importButton.addEventListener('click', () => importWorkspaceFeishuPrd().catch((error) => message(error.message, 'error'))); bindWorkspacePathActions(els.prdCard); }
  function renderGates() {
    const step = state.status.steps['manual-release'];
    if (!step) { els.gatesPanel.innerHTML = ''; return; }
    const checkpoint = step.checkpoint || {};
    const validation = state.status.deliveryValidation;
    const approved = checkpoint.status === 'approved';
    const ready = validation.status === 'ready' && !state.status.risks.unresolved.length;
    const evidence = (checkpoint.reviewFiles || []).map((item) =>
      `<span class="evidence ${item.exists ? 'ok' : 'missing'}">${escapeHtml(item.path)}</span>`).join('');
    const details = validation.issues.length ? validation.issues : [
      checkpoint.staleReason || checkpoint.rejection?.note || (ready ? '核对以下文件及所有上线附件。' : '需要交付时，运行 dw delivery collect 并补充上线清单。'),
    ];
    const checklist = (step.checklist || []).map((item) =>
      `<label><input type="checkbox" data-release-check="${escapeHtml(item.id)}" ${approved ? 'checked disabled' : ''} /> ${escapeHtml(item.label)}</label>`).join('');
    const actions = approved ? '<span class="badge status-approved">已确认，未执行发布</span>' :
      '<input data-release-note placeholder="确认或退回说明" /><button data-release-action="approve" class="primary" type="button">人工确认发布</button><button data-release-action="reject" type="button">退回修改</button>';
    const attachments = (validation.attachments || []).map((file) => `<li>${escapeHtml(file)}</li>`).join('');
    els.gatesPanel.innerHTML = `<article class="card gate">
      <div><h3>人工发布确认</h3>${details.map((item) => `<p>${escapeHtml(item)}</p>`).join('')}</div>
      <div class="gate-evidence">${evidence}</div>${attachments ? `<ul>${attachments}</ul>` : ''}
      ${ready ? `<div class="capability-group">${checklist}</div><div class="gate-actions">${actions}</div>` : ''}
    </article>`;
    els.gatesPanel.querySelectorAll('[data-release-action]').forEach((button) =>
      button.addEventListener('click', () => releaseAction(button.dataset.releaseAction).catch((error) => message(error.message, 'error'))));
  }
  function artifactPaths() {
    const items = [...state.status.artifactFiles, ...state.status.inputFiles, ...(state.status.steps['manual-release']?.checkpoint?.reviewFiles || []).filter((item) => item.exists)];
    return new Set(items.map((item) => item.path));
  }
  function bindWorkspacePathActions(container) { container.querySelectorAll('[data-open-workspace-path]').forEach((button) => button.addEventListener('click', () => openWorkspacePath(button.dataset.openWorkspacePath).catch((error) => message(error.message, 'error')))); }
  function bindConfiguredFolderActions(container) { container.querySelectorAll('[data-open-configured-folder]').forEach((button) => button.addEventListener('click', () => openConfiguredFolder(button.dataset.openConfiguredFolder, button.dataset.appName || '').catch((error) => message(error.message, 'error')))); }
  function stateCard(title, description, files, target = '', directory = '') {
    const paths = artifactPaths();
    const existing = files.filter((file) => paths.has(file));
    const formal = directory.startsWith('delivery');
    const ready = formal && existing.length > 0 && state.status.deliveryValidation.status === 'ready';
    const label = !formal ? '按需使用' : ready ? '已校验' : existing.length ? '待核验' : '待准备';
    const actions = [
      target && `<button data-view-target="${escapeHtml(target)}" type="button">查看详情</button>`,
      existing[0] && `<button data-open-workspace-path="${escapeHtml(existing[0])}" type="button">查看文件</button>`,
      `<button data-open-workspace-path="${escapeHtml(directory || '.')}" type="button">打开目录</button>`,
    ].filter(Boolean).join('');
    return `<article class="card delivery-card ${ready ? 'ready' : 'pending'}"><div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(description)}</p></div>
      <span class="badge ${ready ? 'status-approved' : ''}">${label}</span><div class="card-actions">${actions}</div></article>`;
  }
  function bindStateCardActions(container) { container.querySelectorAll('[data-view-target]').forEach((button) => button.addEventListener('click', () => switchView(button.dataset.viewTarget))); bindWorkspacePathActions(container); }
  function renderDeliveryOverview() {
    const files = deliveryFiles();
    els.overviewCards.innerHTML = [
      stateCard('需求资料', '原件、补充上下文与可选领域资料。', ['input/request.md'], 'context', 'input'),
      stateCard('开发与验证', '直接修改代码。分析和技术方案按需保留。', [], 'development', 'workspace'),
      stateCard('测试材料', '用例、数据、冒烟和回放证据。', ['test/测试说明.md'], 'development', 'test'),
      stateCard('上线准备', '测试报告、变更顺序、验证与回滚。', files.slice(2), 'delivery', 'delivery'),
    ].join('');
    bindStateCardActions(els.overviewCards);
  }
  function renderDevelopment() {
    const risks = state.status.risks || {};
    const riskCards = (risks.unresolved || []).map((risk) => {
      const id = escapeHtml(risk.id);
      const waiting = risk.status === 'waiting';
      const action = (key, label) => `<button data-risk-action="${key}" data-risk-id="${id}" type="button">${label}</button>`;
      return `<article class="card delivery-card pending"><div><h3>${id} · ${escapeHtml(risk.type)}</h3>
        <p>${escapeHtml(risk.scope)}</p><p>${escapeHtml(risk.impact)}</p><small>回退方式　${escapeHtml(risk.rollback)}</small></div>
        <span class="badge status-blocked">${waiting ? '待决定' : '已拒绝'}</span>
        ${risk.decision ? `<p>${escapeHtml(risk.decision.note)}</p>` : ''}
        <input data-risk-note="${id}" placeholder="决定或关闭原因" /><div class="card-actions">
        ${waiting ? action('approve', '批准') + action('reject', '拒绝') : ''}${action('cancel', '确认未执行并关闭')}</div></article>`;
    }).join('');
    els.developmentCards.innerHTML = stateCard('开发笔记', '按需记录技术方案和排查结论。', ['workspace/技术方案.md'], '', 'workspace')
      + stateCard('测试材料', '保存可复用的用例、测试数据和回放结果。', ['test/测试说明.md'], '', 'test')
      + riskCards + (risks.total ? stateCard('决策记录', `已批准 ${risks.approved} 项，已关闭 ${risks.cancelled} 项。`, [], '', '.workflow/risks') : '');
    bindStateCardActions(els.developmentCards);
    els.developmentCards.querySelectorAll('[data-risk-action]').forEach((button) =>
      button.addEventListener('click', () => riskAction(button.dataset.riskId, button.dataset.riskAction).catch((error) => message(error.message, 'error'))));
  }
  function reportCards() {
    const files = deliveryFiles();
    return stateCard('单元测试报告', '应用版本、Surefire 和 Failsafe 测试结果。', files.slice(0, 1), '', 'delivery')
      + stateCard('字节码覆盖率报告', 'JaCoCo 指令、分支和行覆盖率。', files.slice(1, 2), '', 'delivery');
  }
  async function collectDelivery() {
    const workspacePath = state.workspacePath;
    if (workspacePath !== state.status.workspacePath) throw new Error('正在切换需求，请稍后再试。');
    const button = $('#collectDeliveryBtn');
    button.dataset.idle = '采集报告';
    setLoading(button, true, '采集中…');
    try {
      const result = await api('/api/delivery/collect', { method: 'POST', body: JSON.stringify({ workspacePath }) });
      if (workspacePath !== state.workspacePath) return;
      await loadWorkspace();
      if (result.issues?.length) { message(result.issues.join('、'), 'error'); return; }
      message(result.draftCreated ? '报告已采集，请补充上线清单。' : '报告已采集，原有清单与附件已保留。');
    } finally {
      setLoading(button, false);
    }
  }
  function renderDeliveryResults() {
    $('#collectDeliveryBtn').hidden = state.status.workflow.version !== 4;
    const files = deliveryFiles().slice(2);
    const dir = files[0] && artifactPaths().has(files[0]) ? files[0].split('/').slice(0, -1).join('/') : 'delivery';
    els.deliveryResultCards.innerHTML = reportCards()
      + stateCard('上线清单', '只列本次变更。按需附上 SQL、Apollo、RocketMQ 或 XXL-JOB 配置。', files, '', dir);
    bindStateCardActions(els.deliveryResultCards);
  }
  function renderDeliveryConfiguration() { const config = state.status.config || {}; const perspective = ['backend', 'frontend', 'qa', 'ops'].includes(config.perspective) ? config.perspective : 'backend'; els.deliveryPerspective.value = perspective; els.deliveryBranchPattern.value = config.branchPattern || ''; const apps = config.apps || []; els.deliveryApps.innerHTML = apps.length ? apps.map((app) => `<article class="delivery-app-row"><div><strong>${escapeHtml(app.name || '未命名应用')}</strong><small>${app.referenceOnly && !state.status.appAccessStates.find((item) => item.name === app.name)?.worktreeExists ? '仅供参考 · ' : ''}${escapeHtml(app.worktreePath || app.sourcePath || '未配置工作目录')}</small></div><label><span>项目 ID</span><input data-project-id-for="${escapeHtml(app.name)}" value="${escapeHtml(app.projectId || '')}" placeholder="可选，用于后续平台跳转" /></label><div><span>基线分支</span><strong>${escapeHtml(app.baseBranch || '待研发确认')}</strong></div><div><span>实施分支</span><strong>${escapeHtml(app.featureBranch || '待研发确认')}</strong></div><button data-open-configured-folder="app" data-app-name="${escapeHtml(app.name)}" type="button">打开目录</button></article>`).join('') : '<p class="delivery-app-empty">当前需求尚未关联应用。</p>'; bindConfiguredFolderActions(els.deliveryApps); }
  async function saveDeliveryConfiguration() { const button = els.saveDeliveryConfigBtn; button.dataset.idle = '保存交付配置'; setLoading(button, true, '保存中…'); try { const config = state.status.config || {}; const projectIds = new Map(Array.from(els.deliveryApps.querySelectorAll('[data-project-id-for]')).map((input) => [input.dataset.projectIdFor, input.value.trim()])); const apps = (config.apps || []).map((app) => ({ ...app, projectId: projectIds.has(app.name) ? projectIds.get(app.name) : (app.projectId || '') })); await api('/api/workspace/config', { method: 'POST', body: JSON.stringify({ workspacePath: state.workspacePath, perspective: els.deliveryPerspective.value, branchPattern: els.deliveryBranchPattern.value.trim(), apps }) }); await loadWorkspace(); message('交付配置已保存。'); } finally { setLoading(button, false); } }
  function renderSidebarWorkspaces() { const items = state.workspaces || []; let visible = state.projectsExpanded ? items : items.slice(0, 10); const current = items.find((workspace) => workspace.path === state.workspacePath); if (!state.projectsExpanded && current && !visible.some((workspace) => workspace.path === current.path)) visible = [...items.slice(0, 9), current]; const rows = visible.map((workspace) => { const isCurrent = workspace.path === state.workspacePath; return `<button class="sidebar-workspace${isCurrent ? ' current' : ''}" data-side-workspace-path="${escapeHtml(workspace.path)}" type="button" title="${escapeHtml(workspace.path)}"><span>${escapeHtml(workspace.name)}</span>${isCurrent ? '<em>当前</em>' : ''}</button>`; }).join(''); const toggle = items.length > 10 ? `<button id="sideProjectsToggle" class="sidebar-projects-toggle" type="button">${state.projectsExpanded ? '收起' : `展开其余 ${items.length - 10} 个`}</button>` : ''; els.sideProjectsList.innerHTML = rows || '<p class="sidebar-projects-empty">暂无 Workspace</p>'; els.sideProjectsList.insertAdjacentHTML('beforeend', toggle); els.sideProjectsList.querySelectorAll('[data-side-workspace-path]').forEach((button) => button.addEventListener('click', async () => { state.workspacePath = button.dataset.sideWorkspacePath; state.view = 'overview'; await loadWorkspace(); })); const toggleButton = $('#sideProjectsToggle'); if (toggleButton) toggleButton.addEventListener('click', () => { state.projectsExpanded = !state.projectsExpanded; renderSidebarWorkspaces(); }); }
  async function loadSidebarWorkspaces() { const root = state.outputRoot || state.tools.workspaceRoot || ''; if (!root) { state.workspaces = []; return; } const data = await api(`/api/workspaces?outputRoot=${encodeURIComponent(root)}`); state.workspaces = data.workspaces || []; }
  function renderSidebar() { updateGlobalSummary(); renderSidebarWorkspaces(); }
  function switchView(view) { state.view = view; document.querySelectorAll('[data-view]').forEach((button) => button.classList.toggle('active', button.dataset.view === view)); document.querySelectorAll('.view-panel').forEach((panel) => panel.classList.toggle('hidden', panel.id !== `${view}View`)); }
  function switchSettingsView(view) { state.settingsView = view; document.querySelectorAll('[data-settings-view]').forEach((button) => button.classList.toggle('active', button.dataset.settingsView === view)); document.querySelectorAll('[data-settings-panel]').forEach((panel) => panel.classList.toggle('hidden', panel.dataset.settingsPanel !== view)); }
  function render() { const active = Boolean(state.status && state.status.isWorkspace); const settingsOpen = state.settingsOpen; els.startScreen.classList.toggle('hidden', active || settingsOpen); els.workspaceScreen.classList.toggle('hidden', !active || settingsOpen); els.settingsScreen.classList.toggle('hidden', !settingsOpen); els.workspaceBadge.classList.toggle('hidden', settingsOpen); els.openFolderBtn.classList.toggle('hidden', !active || settingsOpen); els.newWorkspaceBtn.classList.toggle('hidden', settingsOpen); els.returnWorkbenchBtn.classList.toggle('hidden', !settingsOpen); els.workspaceBadge.textContent = active ? '当前需求' : '未选择需求'; els.pageTitle.textContent = settingsOpen ? '工作台设置' : (active ? (state.status.config.demandName || basename(state.workspacePath)) : '建立一份需求 Workspace'); renderSidebar(); if (settingsOpen) { switchSettingsView(state.settingsView); return; } if (!active) return; renderNext(); renderDeliveryOverview(); renderDomainCard(); renderCapabilitiesCard(); renderPrdCard(); renderDeliveryConfiguration(); renderDevelopment(); renderDeliveryResults(); renderGates(); switchView(state.view); }
  async function openGlobalConfig() { await loadGlobalConfig(); const integrations = state.tools.integrations || {}; const feishu = integrations.feishu || {}; const mcp = integrations.mcp || {}; els.globalWorkspaceRoot.value = state.outputRoot || state.tools.workspaceRoot || ''; els.globalSkills.value = normalizeList(state.tools.globalSkills).join('\n'); els.globalRules.value = normalizeList(state.tools.globalRules).join('\n'); els.globalNotes.value = state.tools.globalNotes || ''; state.mcpServers = (Array.isArray(mcp.servers) ? mcp.servers : normalizeList(mcp.servers)).map(normalizeMcpServerForUi).filter((item) => item && item.url); els.feishuEnabled.checked = feishu.enabled !== false && Boolean(feishu.mode && feishu.mode !== 'disabled'); els.feishuMode.value = feishu.mode || 'disabled'; els.feishuProxyBaseUrl.value = feishu.proxyBaseUrl || ''; els.feishuCliCommand.value = feishu.cliCommand || ''; els.feishuTokenRef.value = feishu.tokenRef || feishu.userAccessTokenRef || feishu.tenantAccessTokenRef || ''; state.settingsOpen = true; state.settingsView = 'general'; render(); renderMcpServers(); refreshFeishuMcpOptions(feishu.mcpServer || feishu.mcpServerUrl || ''); refreshHarnessClientStatus().catch((error) => { els.harnessClientStatus.textContent = `读取授权状态失败：${error.message}`; }); }
  function closeGlobalConfig() { state.settingsOpen = false; render(); }
  async function saveGlobalConfig() { const root = els.globalWorkspaceRoot.value.trim(); if (!root) throw new Error('请选择默认项目目录'); const integrations = { ...(state.tools.integrations || {}), mcp: { ...((state.tools.integrations || {}).mcp || {}), servers: state.mcpServers.map(mcpServerPayload) }, feishu: { ...((state.tools.integrations || {}).feishu || {}), enabled: els.feishuEnabled.checked, mode: els.feishuEnabled.checked ? els.feishuMode.value : 'disabled', mcpServer: els.feishuMcpServer.value.trim(), proxyBaseUrl: els.feishuProxyBaseUrl.value.trim(), cliCommand: els.feishuCliCommand.value.trim(), tokenRef: els.feishuTokenRef.value.trim() } }; const tools = { ...state.tools, workspaceRoot: root, globalSkills: normalizeList(els.globalSkills.value), globalRules: normalizeList(els.globalRules.value), globalNotes: els.globalNotes.value.trim(), integrations }; const button = els.saveGlobalConfigBtn; button.dataset.idle = '保存设置'; setLoading(button, true, '保存中…'); try { const result = await api('/api/tools/config', { method: 'POST', body: JSON.stringify({ tools }) }); state.tools = result.tools || tools; await persistDefaultRoot(root); await loadGlobalConfig(); await loadSidebarWorkspaces(); if (state.workspacePath) await api('/api/workspace/capabilities/refresh', { method: 'POST', body: JSON.stringify({ workspacePath: state.workspacePath }) }); message('工作台设置已保存。'); render(); } finally { setLoading(button, false); } }
  async function loadGitIdentityDefaults() { const identity = await api('/api/system/git-identity'); if (!els.demandOwnerName.value.trim()) els.demandOwnerName.value = identity.name || ''; if (!els.demandOwnerId.value.trim()) els.demandOwnerId.value = identity.id || ''; }
  async function checkForUpdate({ announce = false } = {}) { const status = await api('/api/system/update-status'); els.updateIndicator.classList.toggle('hidden', !status.updateAvailable); if (announce) message(status.updateAvailable ? `发现新版本 ${status.latestVersion}（当前 ${status.currentVersion}）。确认后可安装，完成后需执行 dw restart。` : `当前已是最新版本 ${status.currentVersion}。`); return status; }
  async function updateClient() { const status = await checkForUpdate(); if (!status.updateAvailable) { message(`当前已是最新版本 ${status.currentVersion}。`); return; } if (!window.confirm(`发现 ${status.latestVersion}，是否现在安装？安装完成后需要执行 dw restart。`)) return; setLoading(els.checkUpdateBtn, true, '更新中…'); try { const result = await api('/api/system/update', { method: 'POST', body: JSON.stringify({ confirm: true }) }); message(result.updated ? `已安装 ${result.latestVersion}。请在终端执行 dw restart 以加载新版本。` : `当前已是最新版本 ${result.currentVersion}。`); } finally { setLoading(els.checkUpdateBtn, false); } }
  async function initialize() {
    els.checkUpdateBtn.addEventListener('click', () => updateClient().catch((error) => message(error.message, 'error')));
    $('#refreshDeliveryBtn').addEventListener('click', () => loadWorkspace().catch((error) => message(error.message, 'error')));
    $('#collectDeliveryBtn').addEventListener('click', () => collectDelivery().catch((error) => message(error.message, 'error')));
    const appState = await api('/api/state');
    const params = new URLSearchParams(window.location.search);
    state.outputRoot = appState.outputRoot || '';
    els.outputRoot.value = state.outputRoot;
    await Promise.all([loadGlobalConfig(), loadGitIdentityDefaults(), checkForUpdate().catch(() => null)]);
    await loadSidebarWorkspaces();
    state.workspacePath = params.get('workspace') || appState.workspacePath || '';
    if (params.get('step') === 'manual-release') state.view = 'delivery';
    if (state.workspacePath) {
      try { await loadWorkspace(); return; }
      catch (error) { state.workspacePath = ''; state.status = null; message(error.message, 'error'); }
    }
    render();
  }
  els.chooseDomainBtn.addEventListener('click', () => chooseDirectory(els.domainRoot, '选择领域资料目录').then(() => { if (els.domainRoot.value.trim()) addDomainSource(); }).catch((error) => message(error.message, 'error'))); els.addDomainSourceBtn.addEventListener('click', () => { try { addDomainSource(); } catch (error) { message(error.message, 'error'); } }); els.chooseOutputRootBtn.addEventListener('click', () => chooseDirectory(els.outputRoot, '选择项目目录').catch((error) => message(error.message, 'error'))); els.createWorkspaceBtn.addEventListener('click', () => createWorkspace().catch((error) => message(error.message, 'error'))); els.newWorkspaceBtn.addEventListener('click', () => { state.workspacePath = ''; state.status = null; state.gates = null; state.domainSources = []; state.view = 'overview'; window.history.replaceState(null, '', window.location.pathname); els.domainRoot.value = ''; els.demandContext.value = ''; renderDomainSources(); render(); }); document.querySelectorAll('[data-view]').forEach((button) => button.addEventListener('click', () => switchView(button.dataset.view))); document.querySelectorAll('[data-settings-view]').forEach((button) => button.addEventListener('click', () => switchSettingsView(button.dataset.settingsView))); els.openFolderBtn.addEventListener('click', () => openFolder().catch((error) => message(error.message, 'error'))); els.copyActionBtn.addEventListener('click', () => copyActionInstruction().catch((error) => message(error.message, 'error'))); els.saveDeliveryConfigBtn.addEventListener('click', () => saveDeliveryConfiguration().catch((error) => message(error.message, 'error'))); els.globalConfigBtn.addEventListener('click', openGlobalConfig); els.returnWorkbenchBtn.addEventListener('click', closeGlobalConfig); els.chooseGlobalWorkspaceRootBtn.addEventListener('click', () => chooseDirectory(els.globalWorkspaceRoot, '选择默认项目目录').catch((error) => message(error.message, 'error'))); els.saveGlobalConfigBtn.addEventListener('click', () => saveGlobalConfig().catch((error) => message(error.message, 'error'))); els.saveHarnessConfigBtn.addEventListener('click', () => saveHarnessConfig().then(() => message('平台同步配置已保存。')).catch((error) => message(error.message, 'error'))); els.loginHarnessClientBtn.addEventListener('click', () => loginHarnessClient().catch((error) => message(error.message, 'error'))); els.logoutHarnessClientBtn.addEventListener('click', () => logoutHarnessClient().catch((error) => message(error.message, 'error'))); els.submitHarnessReportBtn.addEventListener('click', () => submitHarnessReport().catch((error) => message(error.message, 'error')));
  els.addMcpServerBtn.addEventListener('click', () => openMcpServerDialog());
  els.closeMcpServerDialogBtn.addEventListener('click', closeMcpServerDialog);
  els.cancelMcpServerBtn.addEventListener('click', closeMcpServerDialog);
  els.deleteMcpServerBtn.addEventListener('click', deleteEditingMcpServer);
  els.mcpServerAuthType.addEventListener('change', updateMcpAuthVisibility);
  els.mcpServerForm.addEventListener('submit', (event) => { event.preventDefault(); try { saveMcpServerFromDialog(); } catch (error) { message(error.message, 'error'); } });
  els.feishuPrdUrl.addEventListener('input', renderFeishuPrdHint);
  renderDomainSources(); renderFeishuPrdHint(); initialize().catch((error) => message(error.message, 'error'));
})();
