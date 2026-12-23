import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { UResource, TransferDirection } from '../core';
import { uploadFolder, FileHandlerContext } from '../fileHandlers';
import { formatBytes } from '../utils';
import type { HubEnvironment, HubRepo } from './model';
import { getHubFileService } from './service';
import { normalizeLocalPath } from './model';

export interface HubUploadResult {
  success: number;
  failed: number;
  cancelled: number;
  skipped: number;
  error?: string;
}

/** Per-environment upload confirmation flag, defaulting to enabled. */
export function confirmUploadEnabled(env: HubEnvironment): boolean {
  return env.config?.hub?.confirmUpload !== false;
}

/**
 * Maps the selected folder's *contents* directly onto the environment's remote
 * root, without adding the selected folder's own name.
 */
export function buildHubUploadContext(folderPath: string, env: HubEnvironment): FileHandlerContext {
  const service = getHubFileService(env);
  const config = service.getConfig();
  const target = UResource.from(vscode.Uri.file(folderPath), {
    localBasePath: folderPath,
    remoteBasePath: config.remotePath,
    remoteId: service.id,
    remote: { host: config.host, port: config.port },
  });
  return { fileService: service, config, target };
}

export async function collectLocalFiles(folderPath: string): Promise<string[]> {
  const files: string[] = [];
  const stack = [folderPath];
  while (stack.length) {
    const dir = stack.pop()!;
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        files.push(full);
      }
    }
  }
  return files;
}

export async function hasUploadableContent(folderPath: string): Promise<boolean> {
  const files = await collectLocalFiles(folderPath);
  return files.length > 0;
}

export async function confirmUploadFolder(
  folderPath: string,
  repoName: string,
  env: HubEnvironment,
  stats: { files: number; bytes: number }
): Promise<boolean> {
  const config = getHubFileService(env).getConfig();
  const destination = config?.remotePath || env.config?.remotePath || '/';
  const message = [
    `将「${path.basename(folderPath)}」的内容上传到仓库「${repoName}」环境「${env.title}」：`,
    `目标根目录：${destination}`,
    `共 ${stats.files} 个文件，合计 ${formatBytes(stats.bytes)}`,
    '所选文件夹的内部内容直接映射到目标根目录，不额外添加所选文件夹名。',
    '同名文件将覆盖，远程多余文件不会被删除。',
  ].join('\n');
  const choice = await vscode.window.showWarningMessage(
    message,
    { modal: true },
    '上传',
    '取消'
  );
  return choice === '上传';
}

/** Runs the existing folder upload handler and summarizes its outcome. */
export async function runFolderUpload(
  folderPath: string,
  repo: HubRepo,
  env: HubEnvironment
): Promise<HubUploadResult> {
  if (env.readOnly) {
    return { success: 0, failed: 0, cancelled: 0, skipped: 0, error: '环境已开启只读模式，禁止上传' };
  }
  const ctx = buildHubUploadContext(folderPath, env);
  const localFiles = await collectLocalFiles(folderPath);
  const totalFiles = localFiles.length;
  if (totalFiles === 0) {
    return { success: 0, failed: 0, cancelled: 0, skipped: 0, error: '所选文件夹没有可上传内容' };
  }
  const stats = await Promise.all(localFiles.map(file => fs.stat(file)));
  const totalBytes = stats.reduce((sum, stat) => sum + stat.size, 0);
  if (
    confirmUploadEnabled(env) &&
    !(await confirmUploadFolder(folderPath, repo.name, env, { files: totalFiles, bytes: totalBytes }))
  ) {
    return { success: 0, failed: 0, cancelled: 0, skipped: 0, error: 'cancelled' };
  }

  // Hub creates its own FileService per environment, so the global
  // serviceManager.onTransferEvent never fires for these tasks. Subscribe to
  // this service's own AFTER_TRANSFER and filter to files under folderPath.
  const localRoot = normalizeLocalPath(folderPath);
  let success = 0;
  let failed = 0;
  let cancelled = 0;
  const processed = new Set<string>();
  const unsubscribe = ctx.fileService.afterTransfer((error, task) => {
    if (task.transferType !== TransferDirection.LOCAL_TO_REMOTE) {
      return;
    }
    const localPath = normalizeLocalPath(task.localFsPath);
    if (localPath !== localRoot && !localPath.startsWith(localRoot + path.sep)) {
      return;
    }
    processed.add(localPath);
    if (task.isCancelled()) {
      cancelled++;
    } else if (error) {
      failed++;
    } else {
      success++;
    }
  });

  try {
    // Always write to a temp file first so a cancelled or failed upload never
    // leaves a half-written file at the live remote target.
    await uploadFolder(ctx, { manualFeedback: true, useTempFile: true });
    const skipped = Math.max(0, totalFiles - processed.size);
    return { success, failed, cancelled, skipped };
  } catch (error) {
    return {
      success,
      failed: failed + 1,
      cancelled,
      skipped: Math.max(0, totalFiles - processed.size),
      error: String(error),
    };
  } finally {
    unsubscribe();
  }
}
