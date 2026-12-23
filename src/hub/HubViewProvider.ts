import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { buildHubTree, findEnvironment, HubTree, normalizeLocalPath, resolveUploadFolder } from './model';
import { setConfigValueAtPath } from '../modules/config';
import { getWorkspaceFolders, showErrorMessage } from '../host';
import { listRemoteDirectory, readRemoteText, remotePathFor, sanitizeSegments } from './remoteBrowse';
import { HUB_PREVIEW_SCHEME, HubPreviewProvider } from './previewProvider';
import type { HubUploadResult } from './upload';
import { getHubFileService } from './service';
import { pushUploadHistory, HubUploadRecord } from './history';
import { downloadRemoteToLocal, findExistingDownloadTargets, pickLocalDownloadDir } from './download';

const LAST_ENV_KEY = 'sftpHub.lastEnv';
const HUB_RESOURCES = ['resources', 'hub'];

interface HubMessage {
  type: string;
  repoId?: string;
  envId?: string;
  path?: string[];
  name?: string;
}

export interface HubUploadMeta {
  repoName: string;
  envTitle: string;
  folderPath: string;
  remotePath: string;
}

export class HubViewProvider implements vscode.WebviewViewProvider {
  static readonly viewId = 'sftpHub';

  private view?: vscode.WebviewView;
  private tree: HubTree = { repos: [], warnings: [] };
  private readonly context: vscode.ExtensionContext;
  private readonly previewProvider: HubPreviewProvider;

  constructor(context: vscode.ExtensionContext) {
    this.context = context;
    this.previewProvider = new HubPreviewProvider();
    context.subscriptions.push(
      vscode.workspace.registerTextDocumentContentProvider(HUB_PREVIEW_SCHEME, this.previewProvider)
    );
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, ...HUB_RESOURCES)],
    };
    webviewView.webview.html = this.renderHtml(webviewView.webview);
    this.context.subscriptions.push(
      webviewView.webview.onDidReceiveMessage(message => this.handleMessage(message))
    );
    webviewView.onDidDispose(() => {
      this.view = undefined;
    });
    // The webview sends `ready` once hub.js has registered its message listener.
  }

  async refresh(): Promise<void> {
    this.tree = await buildHubTree(getWorkspaceFolders() ?? []);
    await this.syncContextKeys();
    this.post({
      type: 'render',
      tree: this.tree,
      warnings: this.tree.warnings,
      lastEnv: this.getLastEnv(),
    });
  }

  private async syncContextKeys(): Promise<void> {
    const locked = new Set<string>();
    for (const repo of this.tree.repos) {
      for (const env of repo.environments) {
        const folder = resolveUploadFolder(repo, env);
        if (folder) {
          locked.add(folder);
          locked.add(normalizeLocalPath(folder));
        }
      }
    }
    await vscode.commands.executeCommand('setContext', 'sftpHub.hasLockedFolder', locked.size > 0);
    await vscode.commands.executeCommand('setContext', 'sftpHub.lockedFolders', Array.from(locked));
  }

  private getLastEnv(): Record<string, string> {
    return this.context.workspaceState.get<Record<string, string>>(LAST_ENV_KEY, {});
  }

  private setLastEnv(repoId: string, envId: string): void {
    const lastEnv = this.getLastEnv();
    if (lastEnv[repoId] === envId) {
      return;
    }
    lastEnv[repoId] = envId;
    void this.context.workspaceState.update(LAST_ENV_KEY, lastEnv);
  }

  private renderHtml(webview: vscode.Webview): string {
    const dir = vscode.Uri.joinPath(this.context.extensionUri, ...HUB_RESOURCES);
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(dir, 'hub.css'));
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(dir, 'hub.js'));
    return fs
      .readFileSync(path.join(dir.fsPath, 'hub.html'), 'utf8')
      .replace(/__CSP_SOURCE__/g, webview.cspSource)
      .replace('__STYLE_URI__', styleUri.toString())
      .replace('__SCRIPT_URI__', scriptUri.toString());
  }

  private post(message: unknown): void {
    void this.view?.webview.postMessage(message);
  }

  recordDownloadResult(record: HubUploadRecord): void {
    pushUploadHistory(this.context, record);
  }

  postUploadResult(envId: string, result: HubUploadResult, meta: HubUploadMeta): void {
    const found = findEnvironment(this.tree, envId);
    pushUploadHistory(this.context, {
      time: new Date().toISOString(),
      ...meta,
      success: result.success,
      failed: result.failed,
      cancelled: result.cancelled,
      skipped: result.skipped,
      error: result.error,
      envId,
      workspacePath: found?.repo.workspacePath,
      configIndex: found?.env.configIndex,
      segments: [],
      localDir: meta.folderPath,
    });
    this.post({ type: 'uploadResult', envId, result });
    void this.refresh();
  }

  private async handleDownload(envId: string | undefined, segments: string[] | undefined): Promise<void> {
    const found = envId ? findEnvironment(this.tree, envId) : undefined;
    if (!found) {
      showErrorMessage('环境已不存在，请刷新列表');
      return;
    }
    const safe = sanitizeSegments(segments);
    if (!safe) {
      showErrorMessage('无效的远程路径');
      return;
    }
    const localDir = await pickLocalDownloadDir();
    if (!localDir) {
      return;
    }
    let existing: string[] = [];
    try {
      existing = await findExistingDownloadTargets(found.env, safe, localDir);
    } catch {
      // if the pre-check fails, downloadRemoteToLocal will surface the real error
    }
    if (existing.length) {
      const sample = existing.slice(0, 3).join('、') + (existing.length > 3 ? ' 等' : '');
      const choice = await vscode.window.showWarningMessage(
        `目标目录已有 ${existing.length} 个同名文件，下载将覆盖：${sample}`,
        { modal: true },
        '覆盖下载',
        '取消'
      );
      if (choice !== '覆盖下载') {
        return;
      }
    }
    const remoteRoot = found.env.config?.remotePath || '/';
    const remoteLabel = remotePathFor(remoteRoot, safe);
    try {
      const result = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: 'SFTP Hub: 正在下载…',
          cancellable: true,
        },
        async (progress, token) => {
          progress.report({ message: remoteLabel });
          return downloadRemoteToLocal(found.env, safe, localDir, token);
        }
      );
      pushUploadHistory(this.context, {
        direction: 'download',
        time: new Date().toISOString(),
        repoName: found.repo.name,
        envTitle: found.env.title,
        folderPath: localDir,
        remotePath: remoteLabel,
        success: result.files,
        failed: result.failed,
        cancelled: result.cancelled,
        skipped: 0,
        error: result.errors[0],
        envId,
        workspacePath: found.repo.workspacePath,
        configIndex: found.env.configIndex,
        segments: safe,
        localDir,
      });
      const summary = `已下载 ${result.files} 个文件到 ${localDir}` +
        (result.failed ? `，失败 ${result.failed} 个` : '') +
        (result.cancelled ? `，取消 ${result.cancelled} 个` : '');
      if (result.failed || result.cancelled) {
        void vscode.window.showWarningMessage(summary);
      } else {
        void vscode.window.showInformationMessage(summary);
      }
    } catch (error) {
      showErrorMessage(`下载失败: ${String(error)}`);
    }
  }

  private async handleMessage(message: HubMessage): Promise<void> {
    switch (message?.type) {
      case 'toggleReadOnly': {
        const found = message.envId ? findEnvironment(this.tree, message.envId) : undefined;
        const repo = found?.repo;
        if (!found || !repo) {
          return;
        }
        try {
          await setConfigValueAtPath(
            repo.configPath,
            ['hub', 'readOnly'],
            !found.env.readOnly,
            (config, index) => index === found.env.configIndex
          );
          await this.refresh();
        } catch (error) {
          showErrorMessage(`更新 Hub 设置失败: ${String(error)}`);
        }
        return;
      }
      case 'ready':
      case 'refresh':
        await this.refresh();
        return;
      case 'selectEnvironment':
      case 'browse':
        if (message.repoId && message.envId) {
          this.setLastEnv(message.repoId, message.envId);
        }
        return;
      case 'createConfig':
        try {
          await vscode.commands.executeCommand('sftp.config');
        } catch (error) {
          showErrorMessage(`打开配置向导失败: ${String(error)}`);
        }
        return;
      case 'config': {
        const repo = this.tree.repos.find(item => item.id === message.repoId);
        if (!repo) {
          return;
        }
        try {
          const document = await vscode.workspace.openTextDocument(vscode.Uri.file(repo.configPath));
          await vscode.window.showTextDocument(document, { preview: true });
        } catch (error) {
          showErrorMessage(`无法打开配置 ${repo.configPath}: ${String(error)}`);
        }
        return;
      }
      case 'listDir': {
        const segments = sanitizeSegments(message.path);
        const key = `${message.envId}::${(message.path || []).join('/')}`;
        if (!segments || !message.envId) {
          this.post({ type: 'dir', key, status: 'error', error: '无效的远程路径' });
          return;
        }
        const found = findEnvironment(this.tree, message.envId);
        if (!found) {
          this.post({ type: 'dir', key, status: 'error', error: '环境已不存在，请刷新列表' });
          return;
        }
        try {
          const listing = await listRemoteDirectory(found.env, segments);
          this.post({ type: 'dir', key, status: 'ready', ...listing });
        } catch (error) {
          this.post({ type: 'dir', key, status: 'error', error: String(error) });
        }
        return;
      }
      case 'preview': {
        const segments = sanitizeSegments(message.path);
        if (!segments || !message.envId) {
          showErrorMessage('无效的远程文件路径');
          return;
        }
        const found = findEnvironment(this.tree, message.envId);
        if (!found) {
          showErrorMessage('环境已不存在，请刷新列表');
          return;
        }
        try {
          const text = await readRemoteText(found.env, segments);
          const uri = this.previewProvider.register(text, segments[segments.length - 1]);
          const document = await vscode.workspace.openTextDocument(uri);
          await vscode.window.showTextDocument(document, { preview: true });
        } catch (error) {
          showErrorMessage(`无法预览远程文件: ${String(error)}`);
        }
        return;
      }
      case 'downloadDir':
        await this.handleDownload(message.envId, message.path);
        return;
      case 'downloadEntry':
        await this.handleDownload(
          message.envId,
          message.name ? [...(message.path || []), message.name] : message.path
        );
        return;
      case 'disconnect': {
        const found = message.envId ? findEnvironment(this.tree, message.envId) : undefined;
        if (found) {
          getHubFileService(found.env).disconnect();
        }
        this.post({ type: 'notice', message: '已断开该环境的连接' });
        return;
      }
      default:
        return;
    }
  }
}

export default HubViewProvider;
