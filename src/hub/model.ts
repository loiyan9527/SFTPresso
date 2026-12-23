import * as path from 'path';
import { getConfigPath, tryLoadConfigs } from '../modules/config';
import type { FileService } from '../core';

export interface HubEnvironment {
  /** Stable within a repo for the lifetime of a config entry (its index). */
  id: string;
  /** Custom title from sftp.json `name`, or a derived fallback. */
  title: string;
  hasCustomTitle: boolean;
  /** True when another environment in the same repo shares this title. */
  duplicateTitle: boolean;
  configIndex: number;
  config: any;
  /** Hub read-only mode: browsing and preview allowed, uploads blocked. */
  readOnly: boolean;
  /** Optional workspace-relative folder lock for Explorer upload actions. */
  uploadFolder?: string;
  workspacePath: string;
  /** Optional injected service; Hub creates its own per-environment service otherwise. */
  service?: FileService;
}

export interface HubRepo {
  /** Normalized workspace folder path, unique across repos. */
  id: string;
  name: string;
  workspacePath: string;
  configPath: string;
  environments: HubEnvironment[];
  /** True when another workspace folder has the same basename. */
  duplicateName: boolean;
  /** Parse/read error of `.vscode/sftp.json`, if any. */
  configError?: string;
}

export interface HubTree {
  repos: HubRepo[];
  warnings: string[];
}

export interface HubWorkspaceFolder {
  name: string;
  uri: { fsPath: string };
}

export type LoadConfigs = (workspacePath: string) => Promise<any[]>;

function normalizeRepoId(fsPath: string): string {
  const normalized = path.normalize(fsPath);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function fallbackTitle(config: any, index: number): string {
  if (typeof config?.host === 'string' && config.host.trim()) {
    return config.host.trim();
  }
  return `环境 ${index + 1}`;
}

function environmentTitle(config: any, index: number): { title: string; hasCustomTitle: boolean } {
  const name = typeof config?.name === 'string' ? config.name.trim() : '';
  return name
    ? { title: name, hasCustomTitle: true }
    : { title: fallbackTitle(config, index), hasCustomTitle: false };
}

export async function buildHubTree(
  workspaceFolders: readonly HubWorkspaceFolder[],
  loadConfigs: LoadConfigs = tryLoadConfigs
): Promise<HubTree> {
  const warnings: string[] = [];
  const nameCounts = new Map<string, number>();

  for (const folder of workspaceFolders) {
    const name = folder.name || path.basename(folder.uri.fsPath);
    const key = name.toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
  }

  const repos: HubRepo[] = [];

  for (const folder of workspaceFolders) {
    const workspacePath = folder.uri.fsPath;
    const name = folder.name || path.basename(workspacePath);
    const repo: HubRepo = {
      id: normalizeRepoId(workspacePath),
      name,
      workspacePath,
      configPath: getConfigPath(workspacePath),
      environments: [],
      duplicateName: (nameCounts.get(name.toLowerCase()) || 0) > 1,
    };

    if (repo.duplicateName) {
      warnings.push(`同名仓库「${name}」存在多个目录，按路径区分：${workspacePath}`);
    }

    let configs: any[] = [];
    try {
      configs = await loadConfigs(workspacePath);
    } catch (error) {
      repo.configError = error instanceof Error ? error.message : String(error);
      warnings.push(`仓库「${name}」配置读取失败：${repo.configError}`);
    }

    const titleCounts = new Map<string, number>();

    configs.forEach((config, index) => {
      const { title, hasCustomTitle } = environmentTitle(config, index);
      const key = title.toLowerCase();
      titleCounts.set(key, (titleCounts.get(key) || 0) + 1);
      repo.environments.push({
        id: `${repo.id}::${index}`,
        title,
        hasCustomTitle,
        duplicateTitle: false,
        configIndex: index,
        config,
        readOnly: config?.hub?.readOnly === true,
        uploadFolder: typeof config?.hub?.uploadFolder === 'string' && config.hub.uploadFolder.trim()
          ? config.hub.uploadFolder.trim()
          : undefined,
        workspacePath,
      });
    });

    titleCounts.forEach((count, key) => {
      if (count > 1) {
        const label = repo.environments.find(env => env.title.toLowerCase() === key)?.title ?? key;
        warnings.push(`仓库「${name}」内环境标题「${label}」重复，请修改 sftp.json 的 name`);
      }
    });
    repo.environments.forEach(env => {
      env.duplicateTitle = (titleCounts.get(env.title.toLowerCase()) || 0) > 1;
    });

    repos.push(repo);
  }

  return { repos, warnings };
}

export function normalizeLocalPath(fsPath: string): string {
  const normalized = path.normalize(fsPath);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

export function resolveUploadFolder(repo: HubRepo, env: HubEnvironment): string | undefined {
  return env.uploadFolder ? path.normalize(path.resolve(repo.workspacePath, env.uploadFolder)) : undefined;
}

export function findEnvironment(tree: HubTree, envId: string): { repo: HubRepo; env: HubEnvironment } | undefined {
  for (const repo of tree.repos) {
    const env = repo.environments.find(item => item.id === envId);
    if (env) {
      return { repo, env };
    }
  }
  return undefined;
}

/** Longest workspace path prefix wins when workspaces are nested. */
export function findRepoForFolder(tree: HubTree, folderPath: string): HubRepo | undefined {
  const normalized = normalizeRepoId(folderPath);
  return tree.repos
    .filter(repo => normalized === repo.id || normalized.startsWith(repo.id + path.sep))
    .sort((a, b) => b.id.length - a.id.length)[0];
}
