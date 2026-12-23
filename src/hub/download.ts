import * as fs from 'fs/promises';
import { createWriteStream } from 'fs';
import * as path from 'path';
import { pipeline } from 'stream/promises';
import * as vscode from 'vscode';
import { FileType, FileEntry, FileSystem } from '../core';
import { isRetryable } from '../core/transferTask';
import type { HubEnvironment } from './model';
import { getHubFileService } from './service';
import { remotePathFor, sanitizeSegments } from './remoteBrowse';

export interface HubDownloadResult {
  files: number;
  bytes: number;
  failed: number;
  cancelled: number;
  localDir: string;
  errors: string[];
}

const MAX_ATTEMPTS = 3;
const RETRY_BASE_DELAY = 400;

interface RemoteFile {
  remotePath: string;
  relativePath: string;
}

async function collectRemoteFiles(
  remoteFs: FileSystem,
  remoteDir: string,
  prefix = '',
  token?: vscode.CancellationToken
): Promise<RemoteFile[]> {
  const files: RemoteFile[] = [];
  if (token?.isCancellationRequested) {
    return files;
  }
  const entries: FileEntry[] = await remoteFs.list(remoteDir);
  for (const entry of entries) {
    if (token?.isCancellationRequested) {
      break;
    }
    if (entry.name === '.' || entry.name === '..') {
      continue;
    }
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.type === FileType.Directory) {
      const nested = await collectRemoteFiles(remoteFs, entry.fspath, relativePath, token);
      files.push(...nested);
    } else {
      files.push({ remotePath: entry.fspath, relativePath });
    }
  }
  return files;
}

function delay(ms: number, token?: vscode.CancellationToken): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      sub?.dispose();
      resolve();
    }, ms);
    const sub = token?.onCancellationRequested(() => {
      clearTimeout(timer);
      sub?.dispose();
      resolve();
    });
  });
}

async function writeRemoteFile(
  remoteFs: FileSystem,
  remotePath: string,
  partPath: string,
  localPath: string
): Promise<number> {
  await fs.mkdir(path.dirname(localPath), { recursive: true });
  try {
    const stream = await remoteFs.get(remotePath);
    await pipeline(stream, createWriteStream(partPath));
    await fs.rename(partPath, localPath);
    return (await fs.stat(localPath)).size;
  } catch (error) {
    await fs.rm(partPath, { force: true });
    throw error;
  }
}

/** Downloads a remote file or directory recursively into a chosen local directory. */
export async function downloadRemoteToLocal(
  env: HubEnvironment,
  segments: string[],
  localDir: string,
  token?: vscode.CancellationToken
): Promise<HubDownloadResult> {
  const safeSegments = sanitizeSegments(segments);
  if (!safeSegments) {
    throw new Error('无效的远程路径');
  }
  const service = getHubFileService(env);
  const config = service.getConfig();
  let remoteFs = await service.getRemoteFileSystem(config);
  const remoteTarget = remotePathFor(config.remotePath, safeSegments);
  const stat = await remoteFs.lstat(remoteTarget);

  let filesToDownload: RemoteFile[];
  if (stat.type === FileType.Directory) {
    filesToDownload = await collectRemoteFiles(remoteFs, remoteTarget, '', token);
  } else {
    filesToDownload = [{ remotePath: remoteTarget, relativePath: path.basename(remoteTarget) }];
  }

  const result: HubDownloadResult = {
    files: 0,
    bytes: 0,
    failed: 0,
    cancelled: 0,
    localDir,
    errors: [],
  };
  const pendingParts = new Set<string>();
  await fs.mkdir(localDir, { recursive: true });

  try {
    for (const file of filesToDownload) {
      if (token?.isCancellationRequested) {
        result.cancelled += filesToDownload.length - result.files - result.failed - result.cancelled;
        break;
      }
      const localPath = path.join(localDir, file.relativePath);
      const partPath = `${localPath}.part`;
      pendingParts.add(partPath);
      let lastError: unknown;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        try {
          result.bytes += await writeRemoteFile(remoteFs, file.remotePath, partPath, localPath);
          result.files++;
          pendingParts.delete(partPath);
          lastError = undefined;
          break;
        } catch (error) {
          lastError = error;
          pendingParts.delete(partPath);
          if (token?.isCancellationRequested || !isRetryable(error) || attempt >= MAX_ATTEMPTS) {
            break;
          }
          await delay(RETRY_BASE_DELAY * 2 ** (attempt - 1), token);
          if (token?.isCancellationRequested) {
            break;
          }
          try {
            remoteFs = await service.getRemoteFileSystem(config);
          } catch {
            // keep the existing fs for the next attempt
          }
        }
      }
      if (token?.isCancellationRequested) {
        if (!lastError) {
          result.cancelled++;
        }
        break;
      }
      if (lastError) {
        result.failed++;
        result.errors.push(`${file.relativePath}: ${String(lastError)}`);
      }
    }
  } finally {
    // Never leave half-written .part files behind on cancel or failure.
    await Promise.all([...pendingParts].map(part => fs.rm(part, { force: true })));
  }

  return result;
}

/** Returns relative paths of remote files that already exist in localDir. */
export async function findExistingDownloadTargets(
  env: HubEnvironment,
  segments: string[],
  localDir: string
): Promise<string[]> {
  const safe = sanitizeSegments(segments);
  if (!safe) {
    return [];
  }
  const service = getHubFileService(env);
  const config = service.getConfig();
  const remoteFs = await service.getRemoteFileSystem(config);
  const remoteTarget = remotePathFor(config.remotePath, safe);
  const stat = await remoteFs.lstat(remoteTarget);
  const files = stat.type === FileType.Directory
    ? await collectRemoteFiles(remoteFs, remoteTarget)
    : [{ remotePath: remoteTarget, relativePath: path.basename(remoteTarget) }];
  const existing: string[] = [];
  for (const file of files) {
    try {
      await fs.access(path.join(localDir, file.relativePath));
      existing.push(file.relativePath);
    } catch {
      // no local file at this path
    }
  }
  return existing;
}

export async function pickLocalDownloadDir(): Promise<string | undefined> {
  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: '选择下载保存位置',
  });
  return picked?.[0]?.fsPath;
}
