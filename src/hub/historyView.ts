import * as vscode from 'vscode';
import { getUploadHistory, HubUploadRecord, onDidChangeUploadHistory } from './history';

export class HubHistoryItem extends vscode.TreeItem {
  constructor(readonly record?: HubUploadRecord, empty = false) {
    if (!record) {
      super('暂无上传记录', vscode.TreeItemCollapsibleState.None);
      this.contextValue = 'sftpHubHistoryEmpty';
      this.iconPath = new vscode.ThemeIcon('info');
      return;
    }

    const folder = record.folderPath.split(/[\\/]/).pop() || record.folderPath;
    const time = new Date(record.time).toLocaleString('zh-CN', { hour12: false });
    const action = record.direction === 'download' ? '下载' : '上传';
    super(`${action} · ${record.envTitle} · ${folder}`, vscode.TreeItemCollapsibleState.None);
    this.description = `${time} · 成功 ${record.success || 0} · 失败 ${record.failed || 0} · 跳过 ${record.skipped || 0} · 取消 ${record.cancelled || 0}`;
    this.tooltip = [
      `${action} · ${record.repoName} / ${record.envTitle}`,
      `时间：${time}`,
      `本地：${record.folderPath}`,
      `远端：${record.remotePath}`,
      `成功 ${record.success || 0} · 失败 ${record.failed || 0} · 跳过 ${record.skipped || 0} · 取消 ${record.cancelled || 0}`,
      record.error && record.error !== 'cancelled' ? `错误：${record.error}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    this.iconPath = new vscode.ThemeIcon(
      record.failed || record.error
        ? 'error'
        : record.cancelled
          ? 'circle-slash'
          : record.direction === 'download'
            ? 'cloud-download'
            : 'cloud-upload'
    );
    this.contextValue = 'sftpHubHistoryItem';
  }
}

export class HubHistoryView implements vscode.TreeDataProvider<HubHistoryItem> {
  static readonly viewId = 'sftpHubHistory';

  private readonly emitter = new vscode.EventEmitter<HubHistoryItem | undefined>();

  readonly onDidChangeTreeData = this.emitter.event;

  constructor(private readonly context: vscode.ExtensionContext) {
    context.subscriptions.push(onDidChangeUploadHistory(() => this.refresh()));
  }

  refresh(): void {
    this.emitter.fire(undefined);
  }

  getTreeItem(element: HubHistoryItem): vscode.TreeItem {
    return element;
  }

  getChildren(): HubHistoryItem[] {
    const history = getUploadHistory(this.context);
    if (!history.length) {
      return [new HubHistoryItem(undefined, true)];
    }
    return history.map(record => new HubHistoryItem(record));
  }
}

export default HubHistoryView;
