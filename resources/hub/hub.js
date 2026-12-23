const vscode = acquireVsCodeApi();
const saved = vscode.getState() || {};
const state = {
  tree: { repos: [], warnings: [] },
  repoId: null,
  envId: null,
  path: [],
  expanded: saved.expanded || [],
  selected: saved.selected || null,
  last: saved.last || {},
  dirs: {},
  lastResult: null,
};
const app = document.getElementById('app');
let menu;
let menuTarget;
let noticeTimer;
let tooltipEl;
let tooltipTimer;

function post(message) {
  vscode.postMessage(message);
}

function dirKey(envId, path) {
  return envId + '::' + path.join('/');
}

function currentRepo() {
  return state.tree.repos.find(repo => repo.id === state.repoId);
}

function currentEnv() {
  return currentRepo()?.environments.find(env => env.id === state.envId);
}

function save() {
  vscode.setState({ expanded: state.expanded, selected: state.selected, last: state.last });
}

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

function button(text, action, cls, title) {
  const node = el('button', text, cls);
  node.type = 'button';
  if (title) node.title = title;
  node.addEventListener('click', action);
  return node;
}

function backIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('back-arrow');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M12.5 8H3.5M7.5 4L3.5 8l4 4');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.8');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

function closeMenu() {
  menu?.remove();
  menu = null;
  menuTarget?.classList.remove('context-target');
  menuTarget = null;
}

function hideTooltip() {
  clearTimeout(tooltipTimer);
  tooltipTimer = undefined;
  tooltipEl?.remove();
  tooltipEl = null;
}

function showTooltip(event, text) {
  hideTooltip();
  if (!text) return;
  const x = event.clientX;
  const y = event.clientY;
  // Brief delay, then position near the cursor like VS Code's own hover tooltips.
  tooltipTimer = setTimeout(() => {
    tooltipEl = el('div', text, 'tooltip');
    document.body.append(tooltipEl);
    const tip = tooltipEl.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    let left = x + 14;
    if (left + tip.width > vw - 4) left = x - tip.width - 14;
    let top = y + 18;
    if (top + tip.height > vh - 4) top = y - tip.height - 14;
    tooltipEl.style.left = Math.max(4, left) + 'px';
    tooltipEl.style.top = Math.max(4, top) + 'px';
  }, 350);
}

function notify(message) {
  document.querySelector('.notice')?.remove();
  clearTimeout(noticeTimer);
  const notice = el('div', message, 'notice');
  notice.setAttribute('role', 'status');
  document.body.append(notice);
  noticeTimer = setTimeout(() => notice.remove(), 2400);
}

function showMenu(event, items) {
  event.preventDefault();
  closeMenu();
  menuTarget = event.currentTarget;
  menuTarget.classList.add('context-target');
  menu = el('div', undefined, 'context-menu');
  menu.setAttribute('role', 'menu');
  items.forEach(item => {
    const node = button(item.label, () => { closeMenu(); item.action(); });
    node.setAttribute('role', 'menuitem');
    node.disabled = !!item.disabled;
    menu.append(node);
  });
  document.body.append(menu);
  const rect = menu.getBoundingClientRect();
  menu.style.left = Math.max(0, Math.min(event.clientX, window.innerWidth - rect.width)) + 'px';
  menu.style.top = Math.max(0, Math.min(event.clientY, window.innerHeight - rect.height)) + 'px';
  // Do not auto-focus the first item: its focus ring looks like a selected state.
}

document.addEventListener('keydown', key => {
  if (!menu) return;
  if (key.key === 'Escape') { key.preventDefault(); closeMenu(); return; }
  if (key.key !== 'ArrowDown' && key.key !== 'ArrowUp') return;
  key.preventDefault();
  const items = [...menu.querySelectorAll('button:not(:disabled)')];
  const index = items.indexOf(document.activeElement);
  const step = key.key === 'ArrowDown' ? 1 : -1;
  const next = index < 0 ? (step > 0 ? 0 : items.length - 1) : (index + step + items.length) % items.length;
  items[next]?.focus();
});

document.addEventListener('pointerdown', event => {
  if (menu && !menu.contains(event.target)) closeMenu();
  hideTooltip();
});
window.addEventListener('blur', () => { closeMenu(); hideTooltip(); });
window.addEventListener('scroll', hideTooltip, true);

function selectEnvironment(repoId, envId) {
  state.selected = envId;
  state.last[repoId] = envId;
  post({ type: 'selectEnvironment', repoId, envId });
  save();
}

function browse(repoId, envId) {
  if (!state.tree.repos.some(repo => repo.id === repoId && repo.environments.some(env => env.id === envId))) {
    state.repoId = null;
    render();
    return;
  }
  state.repoId = repoId;
  state.envId = envId;
  state.path = [];
  selectEnvironment(repoId, envId);
  post({ type: 'browse', repoId, envId });
  requestDir();
  render();
}

function requestDir() {
  if (!state.envId) return;
  const key = dirKey(state.envId, state.path);
  if (!state.dirs[key]) {
    state.dirs[key] = { status: 'loading' };
    post({ type: 'listDir', envId: state.envId, path: [...state.path] });
  }
  render();
}

function envTooltip(env) {
  const parts = [];
  if (env.config?.name) parts.push('标题：' + env.config.name);
  if (env.config?.host) parts.push('主机：' + env.config.host);
  if (env.config?.remotePath) parts.push('远端根目录：' + env.config.remotePath);
  if (env.duplicateTitle) parts.push('注意：同仓库内标题重复');
  if (env.configError) parts.push('配置错误：' + env.configError);
  return parts.join('\n');
}

function renderWarnings() {
  const warnings = state.tree.warnings || [];
  if (!warnings.length) return;
  const box = el('div', undefined, 'warning');
  box.append(el('div', warnings.slice(0, 3).join('\n')));
  if (warnings.length > 3) box.append(el('div', '还有 ' + (warnings.length - 3) + ' 条提示'));
  app.append(box);
}

function tree() {
  const bar = el('div', undefined, 'bar');
  bar.append(el('span', '仓库列表', 'label'), button('↻', () => post({ type: 'refresh' }), 'action', '刷新仓库列表'));
  app.append(bar);
  renderWarnings();

  if (!state.tree.repos.length) {
    app.append(el('div', '当前工作区没有文件夹。', 'empty'));
    return;
  }

  state.tree.repos.forEach(repo => {
    const group = el('details', undefined, 'repo-group');
    group.open = state.expanded.includes(repo.id);
    const label = repo.duplicateName ? repo.name + ' (' + repo.workspacePath + ')' : repo.name;
    const summary = el('summary', label);
    const summaryTip = repo.configError ? repo.configPath + '\n' + repo.configError : repo.workspacePath;
    summary.addEventListener('mouseenter', event => showTooltip(event, summaryTip));
    summary.addEventListener('mouseleave', hideTooltip);
    summary.addEventListener('contextmenu', event => showMenu(event, [
      { label: '打开 sftp.json', action: () => post({ type: 'config', repoId: repo.id }) },
      { label: '刷新列表', action: () => post({ type: 'refresh' }) },
    ]));
    group.append(summary);
    group.addEventListener('toggle', () => {
      const next = new Set(state.expanded);
      if (group.open) next.add(repo.id); else next.delete(repo.id);
      state.expanded = [...next];
      save();
    });

    if (repo.configError) {
      group.append(el('div', '配置读取失败：' + repo.configError, 'empty'));
    } else if (!repo.environments.length) {
      const empty = el('div', undefined, 'empty');
      empty.append(el('div', '尚未配置环境'));
      empty.append(button('创建 sftp.json', () => post({ type: 'createConfig', repoId: repo.id }), 'action'));
      group.append(empty);
    }

    repo.environments.forEach(env => {
      const node = button('', () => selectEnvironment(repo.id, env.id), 'env');
      node.dataset.id = env.id;
      const tip = envTooltip(env);
      node.setAttribute('aria-label', tip);
      node.addEventListener('mouseenter', event => showTooltip(event, tip));
      node.addEventListener('mouseleave', hideTooltip);
      node.append(el('span', env.title, 'env-title'));
      if (env.duplicateTitle) node.append(el('span', '⚠', 'env-flag'));
      if (env.readOnly) node.append(el('span', '🔒', 'env-flag'));
      node.addEventListener('contextmenu', event => {
        selectEnvironment(repo.id, env.id);
        showMenu(event, [
          { label: '浏览', action: () => browse(repo.id, env.id) },
          { label: env.readOnly ? '关闭只读' : '开启只读', action: () => post({ type: 'toggleReadOnly', repoId: repo.id, envId: env.id }) },
          { label: '打开 sftp.json', action: () => post({ type: 'config', repoId: repo.id }) },
          { label: '断开连接', action: () => post({ type: 'disconnect', envId: env.id }) },
          { label: '刷新列表', action: () => post({ type: 'refresh' }) },
        ]);
      });
      node.addEventListener('dblclick', () => browse(repo.id, env.id));
      node.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); browse(repo.id, env.id); }
      });
      group.append(node);
    });
    app.append(group);
  });
}

function browser() {
  const repo = currentRepo();
  const env = currentEnv();
  if (!repo || !env) { state.repoId = null; state.path = []; render(); return; }
  const panel = el('section', undefined, 'browser');
  const target = el('div', undefined, 'target');
  const repoName = button('', () => { state.repoId = null; state.path = []; render(); }, 'repo-back');
  const titleText = repo.name + ' / ' + env.title;
  repoName.setAttribute('aria-label', '返回仓库列表，当前：' + titleText);
  repoName.append(backIcon(), el('span', titleText, 'repo-title'));
  repoName.addEventListener('mouseenter', event => showTooltip(event, titleText));
  repoName.addEventListener('mouseleave', hideTooltip);
  target.append(repoName);

  const select = el('select');
  select.setAttribute('aria-label', '当前环境');
  repo.environments.forEach(item => {
    const option = el('option', item.title);
    option.value = item.id;
    option.selected = item.id === env.id;
    select.append(option);
  });
  select.addEventListener('change', () => browse(repo.id, select.value));
  const selectWrap = el('div', undefined, 'env-select');
  selectWrap.append(select);
  target.append(selectWrap);
  panel.append(target);

  const location = el('div', undefined, 'location');
  const pathText = '/' + state.path.join('/');
  const pathLabel = el('div', pathText, 'path-display');
  pathLabel.title = pathText;
  const readonlyBtn = button(
    env.readOnly ? '🔒 只读' : '🔓 可上传',
    () => post({ type: 'toggleReadOnly', repoId: repo.id, envId: env.id }),
    'action readonly-toggle' + (env.readOnly ? ' active' : ''),
    env.readOnly ? '已开启只读，禁止上传；点击关闭只读' : '点击切换为只读模式（禁止上传）'
  );
  const downloadBtn = button(
    '⬇ 下载',
    () => post({ type: 'downloadDir', envId: env.id, path: [...state.path] }),
    'action download-btn',
    '下载当前目录下的所有文件'
  );
  location.append(
    pathLabel,
    downloadBtn,
    readonlyBtn,
    button('↻', () => { delete state.dirs[dirKey(env.id, state.path)]; requestDir(); }, 'action', '刷新当前目录')
  );
  panel.append(location);

  const listing = el('div', undefined, 'listing');
  const columns = el('div', undefined, 'columns');
  columns.append(el('span', '文件名'), el('span', '大小', 'size'), el('span', '最近修改', 'modified'));
  const rows = el('div', undefined, 'file-rows');
  listing.append(columns, rows);

  function row(name, isFolder, size, modified, action, title) {
    const node = button('', action, 'file-row', title || name);
    const nameCell = el('span', undefined, 'file-name');
    nameCell.append(el('span', isFolder ? '▰' : '▤', 'file-icon'), el('span', name));
    node.append(nameCell, el('span', size, 'size'), el('span', modified, 'modified'));
    node.addEventListener('contextmenu', event => {
      const items = [
        { label: '下载' + (isFolder ? '文件夹' : '文件'), action: () =>
          post({ type: 'downloadEntry', envId: env.id, path: [...state.path], name }) },
      ];
      if (!isFolder) {
        items.push({ label: '只读预览', action });
      }
      showMenu(event, items);
    });
    rows.append(node);
  }

  const parent = button('', () => {
    if (!state.path.length) return;
    state.path.pop();
    requestDir();
  }, 'file-row', '单击返回上级目录');
  const parentName = el('span', undefined, 'file-name');
  parentName.append(el('span', '↰', 'file-icon'), el('span', '.. 返回上级目录'));
  parent.append(parentName, el('span', '', 'size'), el('span', '', 'modified'));
  parent.disabled = state.path.length === 0;
  if (parent.disabled) parent.title = '已在根目录';
  rows.append(parent);

  const dir = state.dirs[dirKey(env.id, state.path)];
  if (!dir || dir.status === 'loading') {
    rows.append(el('div', '正在加载远程目录…', 'empty'));
  } else if (dir.status === 'error' || dir.status === 'unavailable') {
    rows.append(el('div', dir.error || '加载失败', 'empty'));
    rows.append(button('重试', () => {
      delete state.dirs[dirKey(env.id, state.path)];
      requestDir();
    }, 'action'));
  } else {
    const entries = dir.entries || [];
    if (!entries.length) rows.append(el('div', '此目录为空', 'empty'));
    entries.forEach(entry => {
      row(entry.name, entry.isDirectory, entry.sizeText || '', entry.modifiedText || '', () => {
        if (entry.isDirectory) {
          state.path.push(entry.name);
          requestDir();
        } else {
          post({ type: 'preview', envId: env.id, path: [...state.path, entry.name] });
        }
      });
    });
    listing.append(el('div', dir.summary || '', 'list-status'));
  }

  panel.append(listing);
  app.append(panel);
}

function renderResult() {
  const result = state.lastResult;
  if (!result) return;
  const card = el('div', undefined, 'result');
  card.append(el('div', '上传结果', 'label'));
  const line = el('div', undefined, 'result-line');
  line.append(
    el('span', '成功 ' + (result.success || 0)),
    el('span', '失败 ' + (result.failed || 0)),
    el('span', '跳过 ' + (result.skipped || 0)),
    el('span', '取消 ' + (result.cancelled || 0))
  );
  card.append(line);
  if (result.error && result.error !== 'cancelled') {
    card.append(el('div', result.error, 'muted'));
  }
  card.append(button('关闭', () => { state.lastResult = null; render(); }, 'action'));
  app.append(card);
}

function render() {
  closeMenu();
  hideTooltip();
  app.replaceChildren();
  if (state.repoId) { browser(); } else { tree(); }
  renderResult();
}

window.addEventListener('message', event => {
  const message = event.data;
  if (message?.type === 'render') {
    state.tree = { repos: message.tree?.repos || [], warnings: message.warnings || [] };
    state.last = { ...state.last, ...(message.lastEnv || {}) };
    if (state.repoId) {
      const repo = currentRepo();
      if (!repo || !repo.environments.some(env => env.id === state.envId)) {
        state.repoId = null;
        state.envId = null;
        state.path = [];
        state.dirs = {};
      }
    }
    save();
    render();
  } else if (message?.type === 'dir') {
    const key = message.key || dirKey(message.envId, message.path || []);
    state.dirs[key] = {
      status: message.status || 'ready',
      entries: message.entries || [],
      error: message.error,
      summary: message.summary,
    };
    if (message.status === 'error') notify(message.error || '远程目录加载失败');
    render();
  } else if (message?.type === 'notice') {
    notify(message.message);
  } else if (message?.type === 'uploadResult') {
    state.lastResult = message.result;
    const prefix = message.envId + '::';
    Object.keys(state.dirs).forEach(key => { if (key.startsWith(prefix)) delete state.dirs[key]; });
    if (state.envId === message.envId) requestDir();
    render();
  }
});

render();
post({ type: 'ready' });
