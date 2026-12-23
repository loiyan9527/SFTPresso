import * as vscode from 'vscode';

const changedEmitter = new vscode.EventEmitter<void>();
export const onDidChangeUploadHistory = changedEmitter.event;

export interface HubUploadRecord {
  direction?: 'upload' | 'download';
  time: string;
  repoName: string;
  envTitle: string;
  folderPath: string;
  remotePath: string;
  success: number;
  failed: number;
  cancelled: number;
  skipped: number;
  error?: string;
  // Fields needed to retry a recorded transfer.
  envId?: string;
  workspacePath?: string;
  configIndex?: number;
  segments?: string[];
  localDir?: string;
}

const HISTORY_KEY = 'sftpHub.uploadHistory';
const HISTORY_LIMIT = 50;

export function getUploadHistory(context: vscode.ExtensionContext): HubUploadRecord[] {
  return context.workspaceState.get<HubUploadRecord[]>(HISTORY_KEY, []);
}

export function pushUploadHistory(
  context: vscode.ExtensionContext,
  record: HubUploadRecord
): HubUploadRecord[] {
  const history = [record, ...getUploadHistory(context)].slice(0, HISTORY_LIMIT);
  void context.workspaceState.update(HISTORY_KEY, history);
  changedEmitter.fire();
  return history;
}

export function clearUploadHistory(context: vscode.ExtensionContext): void {
  void context.workspaceState.update(HISTORY_KEY, []);
  changedEmitter.fire();
}
