import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { buildHubTree, findRepoForFolder, normalizeLocalPath, resolveUploadFolder } from './model';
import { getWorkspaceFolders, showErrorMessage, showInformationMessage } from '../host';
import { runFolderUpload } from './upload';
import { downloadRemoteToLocal, pickLocalDownloadDir } from './download';
import { HubHistoryItem } from './historyView';
import { HubViewProvider } from './HubViewProvider';
import { clearUploadHistory } from './history';

export const COMMAND_HUB_UPLOAD_FOLDER = 'sftpHub.uploadFolder';
export const COMMAND_HUB_CLEAR_HISTORY = 'sftpHub.clearHistory';
export const COMMAND_HUB_RETRY_TRANSFER = 'sftpHub.retryTransfer';

export function registerHubCommands(
  context: vscode.ExtensionContext,
  hubView: HubViewProvider
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand(COMMAND_HUB_CLEAR_HISTORY, () => {
      clearUploadHistory(context);
    }),
    vscode.commands.registerCommand(
      COMMAND_HUB_RETRY_TRANSFER,
      async (item?: HubHistoryItem) => {
        const record = item?.record;
        if (!record) {
          showErrorMessage('找不到要重试的传输记录');
          return;
        }
        const tree = await buildHubTree(getWorkspaceFolders() ?? []);
        const repo = tree.repos.find(r => r.workspacePath === record.workspacePath);
        const env = record.envId
          ? tree.repos.flatMap(r => r.environments).find(e => e.id === record.envId)
          : undefined;
        if (!repo || !env) {
          showErrorMessage('该传输记录对应的环境已不存在，请重新选择目标');
          return;
        }

        if (record.direction === 'download') {
          const localDir = record.localDir && await fs.stat(record.localDir).then(s => s.isDirectory()).catch(() => false)
            ? record.localDir
            : await pickLocalDownloadDir();
          if (!localDir) {
            return;
          }
          const segments = record.segments || [];
          try {
            const result = await vscode.window.withProgress(
              {
                location: vscode.ProgressLocation.Notification,
                title: 'SFTP Hub: 正在重试下载…',
                cancellable: true,
              },
              async (progress, token) => {
                progress.report({ message: record.remotePath });
                return downloadRemoteToLocal(env, segments, localDir, token);
              }
            );
            hubView.recordDownloadResult({
              direction: 'download',
              time: new Date().toISOString(),
              repoName: repo.name,
              envTitle: env.title,
              folderPath: localDir,
              remotePath: record.remotePath,
              success: result.files,
              failed: result.failed,
              cancelled: result.cancelled,
              skipped: 0,
              error: result.errors[0],
              envId: env.id,
              workspacePath: repo.workspacePath,
              configIndex: env.configIndex,
              segments,
              localDir,
            });
          } catch (error) {
            showErrorMessage(`重试下载失败: ${String(error)}`);
          }
          return;
        }

        const folderPath = record.folderPath;
        if (!folderPath || !await fs.stat(folderPath).then(s => s.isDirectory()).catch(() => false)) {
          showErrorMessage(`源文件夹不存在：${folderPath || '(未知)'}`);
          return;
        }
        const result = await runFolderUpload(folderPath, repo, env);
        hubView.postUploadResult(env.id, result, {
          repoName: repo.name,
          envTitle: env.title,
          folderPath,
          remotePath: env.config?.remotePath || '/',
        });
      }
    )
  );
  context.subscriptions.push(
    vscode.commands.registerCommand(
      COMMAND_HUB_UPLOAD_FOLDER,
      async (uri?: vscode.Uri) => {
        if (!uri || uri.scheme !== 'file') {
          showInformationMessage('请在资源管理器中右键点击文件夹，选择「SFTP Hub: 上传文件夹」');
          return;
        }

        const folderPath = uri.fsPath;
        let stat;
        try {
          stat = await fs.stat(folderPath);
        } catch (error) {
          showErrorMessage(`无法读取文件夹: ${String(error)}`);
          return;
        }
        if (!stat.isDirectory()) {
          showInformationMessage('请选择一个文件夹进行上传');
          return;
        }

        const tree = await buildHubTree(getWorkspaceFolders() ?? []);
        const repo = findRepoForFolder(tree, folderPath);
        if (!repo) {
          showErrorMessage('所选文件夹不在当前工作区的仓库中');
          return;
        }
        if (!repo.environments.length) {
          showErrorMessage(`仓库「${repo.name}」尚未配置环境，请先在 .vscode/sftp.json 中添加`);
          return;
        }

        const clicked = normalizeLocalPath(path.normalize(folderPath));
        const environments = repo.environments.filter(env => {
          if (env.readOnly) {
            return false;
          }
          const locked = resolveUploadFolder(repo, env);
          return !locked || normalizeLocalPath(locked) === clicked;
        });
        if (!environments.length) {
          if (repo.environments.every(env => env.readOnly)) {
            showErrorMessage('该仓库所有环境均为只读，禁止上传');
          } else if (repo.environments.some(env => resolveUploadFolder(repo, env))) {
            showErrorMessage('此文件夹未锁定为上传目录，请右键配置中 hub.uploadFolder 指定的文件夹');
          } else {
            showErrorMessage('没有可上传的环境（只读环境已隐藏）');
          }
          return;
        }

        const picked = await vscode.window.showQuickPick(
          environments.map(env => ({
            label: env.title + (env.duplicateTitle ? ' ⚠' : ''),
            description: env.config?.host,
            detail: env.duplicateTitle
              ? '同仓库内环境标题重复；远端根目录：' + (env.config?.remotePath || '/')
              : '远端根目录：' + (env.config?.remotePath || '/'),
            env,
          })),
          {
            placeHolder: `选择「${repo.name}」的目标环境`,
            ignoreFocusOut: true,
          }
        );
        if (!picked) {
          return;
        }
        if (picked.env.readOnly) {
          showInformationMessage(`环境「${picked.env.title}」已开启只读模式，禁止上传`);
          return;
        }

        const result = await runFolderUpload(folderPath, repo, picked.env);
        hubView.postUploadResult(picked.env.id, result, {
          repoName: repo.name,
          envTitle: picked.env.title,
          folderPath,
          remotePath: picked.env.config?.remotePath || '/',
        });
      }
    )
  );
}
