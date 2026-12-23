import { FileType, upath } from '../core';
import { formatBytes } from '../utils';
import type { HubEnvironment } from './model';
import { getHubFileService } from './service';

export interface HubFileEntry {
  name: string;
  isDirectory: boolean;
  sizeText: string;
  modifiedText: string;
  fspath: string;
}

export interface HubDirectoryListing {
  entries: HubFileEntry[];
  summary: string;
}

/** Reject traversal or separators coming from the webview before joining remote paths. */
export function sanitizeSegments(segments: string[] | undefined): string[] | undefined {
  if (!Array.isArray(segments)) {
    return undefined;
  }
  return segments.every(
    segment =>
      typeof segment === 'string' &&
      segment.length > 0 &&
      segment !== '.' &&
      segment !== '..' &&
      !segment.includes('/') &&
      !segment.includes('\\') &&
      !segment.includes('\0')
  )
    ? segments
    : undefined;
}

export function remotePathFor(remoteRoot: string, segments: string[]): string {
  return upath.join(remoteRoot || '/', ...segments);
}

function formatModified(mtime: number): string {
  if (!mtime || !isFinite(mtime)) {
    return '';
  }
  // FileStats.mtime is epoch milliseconds in both SFTP and FTP file systems.
  const date = new Date(mtime);
  if (isNaN(date.getTime())) {
    return '';
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export async function listRemoteDirectory(
  env: HubEnvironment,
  segments: string[]
): Promise<HubDirectoryListing> {
  const service = getHubFileService(env);
  const config = service.getConfig();
  const remoteFs = await service.getRemoteFileSystem(config);
  const target = remotePathFor(config.remotePath, segments);
  const entries = await remoteFs.list(target);

  const mapped: HubFileEntry[] = entries
    .filter(entry => entry.name !== '.' && entry.name !== '..')
    .map(entry => ({
      name: entry.name,
      isDirectory: entry.type === FileType.Directory,
      sizeText: entry.type === FileType.Directory ? '' : formatBytes(entry.size),
      modifiedText: formatModified(entry.mtime),
      fspath: entry.fspath,
    }))
    .sort((a, b) => (a.isDirectory === b.isDirectory ? a.name.localeCompare(b.name) : a.isDirectory ? -1 : 1));

  const folders = mapped.filter(entry => entry.isDirectory).length;
  const files = mapped.length - folders;
  return {
    entries: mapped,
    summary: `${files} 个文件 · ${folders} 个目录`,
  };
}

export const MAX_PREVIEW_BYTES = 2 * 1024 * 1024;

/** Reads a remote file as UTF-8 text for a read-only virtual document. */
export async function readRemoteText(env: HubEnvironment, segments: string[]): Promise<string> {
  const service = getHubFileService(env);
  const config = service.getConfig();
  const remoteFs = await service.getRemoteFileSystem(config);
  const target = remotePathFor(config.remotePath, segments);
  const stats = await remoteFs.lstat(target);
  if (stats.type === FileType.Directory) {
    throw new Error('无法预览目录');
  }
  if (stats.size > MAX_PREVIEW_BYTES) {
    throw new Error(`文件超过 ${formatBytes(MAX_PREVIEW_BYTES)}，暂不支持预览`);
  }
  const data = await remoteFs.readFile(target);
  const text = Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
  if (text.includes('\0')) {
    throw new Error('二进制文件不支持文本预览');
  }
  return text;
}
