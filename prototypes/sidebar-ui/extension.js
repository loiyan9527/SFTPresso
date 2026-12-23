const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const samples = [
  { id: 'a', name: '项目 A', environments: [
    { id: 'a-dev', name: '开发环境', entries: [
      { name: 'assets', children: [{ name: 'app.js', content: '// 开发环境示例\nconsole.log("hello");\n' }] },
      { name: 'index.html', content: '<!doctype html>\n<title>项目 A · 开发环境</title>\n' }
    ] },
    { id: 'a-test', name: '测试环境', entries: [
      { name: 'assets', children: [{ name: 'app.js', content: '// 测试环境示例\n' }] },
      { name: 'index.html', content: '<!doctype html>\n<title>项目 A · 测试环境</title>\n' },
      { name: 'config.json', content: '{\n  "title": "测试环境示例"\n}\n' }
    ] },
    { id: 'a-prod', name: '正式环境', entries: [] }
  ] },
  { id: 'b', name: '项目 B', environments: [
    { id: 'b-test', name: '测试环境', entries: [{ name: 'readme.txt', content: '项目 B 的模拟文件。\n' }] },
    { id: 'b-prod', name: '正式环境', entries: [] }
  ] },
  { id: 'c', name: '项目 C', environments: [] }
];

function findFile(environmentId, filePath) {
  const environment = samples.flatMap(repo => repo.environments).find(env => env.id === environmentId);
  if (!environment || !Array.isArray(filePath)) return undefined;
  let entries = environment.entries;
  let entry;
  for (const name of filePath) {
    entry = entries.find(item => item.name === name);
    if (!entry) return undefined;
    entries = entry.children || [];
  }
  return entry && typeof entry.content === 'string' ? entry : undefined;
}

function activate(context) {
  const previewProvider = {
    provideTextDocumentContent(uri) {
      const [environmentId, ...filePath] = uri.path.split('/').filter(Boolean);
      if (environmentId === 'config') {
        const repo = samples.find(item => item.id === filePath[0]);
        return repo ? JSON.stringify({ name: repo.name, environments: repo.environments.map(env => env.name) }, null, 2) : '';
      }
      return findFile(environmentId, filePath)?.content || '';
    }
  };
  context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider('hub-prototype', previewProvider));
  const provider = {
    resolveWebviewView(view) {
      view.webview.options = { enableScripts: true };
      const template = fs.readFileSync(path.join(__dirname, 'sidebar.html'), 'utf8');
      view.webview.html = template.replace('__SAMPLE_DATA__', JSON.stringify(samples).replace(/</g, '\\u003c'));
      view.webview.onDidReceiveMessage(async message => {
        let uri;
        if (message?.type === 'config') {
          if (!samples.some(repo => repo.id === message.repoId)) return;
          uri = vscode.Uri.from({ scheme: 'hub-prototype', path: '/config/' + message.repoId + '/sftp.json' });
        } else if (message?.type === 'preview') {
          const file = findFile(message.environmentId, message.filePath);
          if (!file) return;
          uri = vscode.Uri.from({ scheme: 'hub-prototype', path: '/' + message.environmentId + '/' + message.filePath.join('/') });
        } else return;
        const document = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(document, { preview: true });
      }, undefined, context.subscriptions);
    }
  };
  context.subscriptions.push(vscode.window.registerWebviewViewProvider('sftpHubPrototype.sidebar', provider));
}

module.exports = { activate };
