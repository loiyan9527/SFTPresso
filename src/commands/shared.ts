import * as fse from 'fs-extra';
import { l10n, Uri, window } from 'vscode';
import { FileService } from '../core';
import logger from '../logger';
import { getAllFileService, getFileService } from '../modules/serviceManager';
import { getConfigPath, readRawConfigsFromPath } from '../modules/config';
import { getActiveTextEditor, getWorkspaceFolders, showInformationMessage } from '../host';
import { connectionToken, ConnectIdentity } from '../credentialStore';

// pick one remote server (including profiles) from every sftp.json in the
// workspace. Reading raw configs avoids the serviceManager baseDir dedupe that
// hides environments sharing the same `context`.
export async function selectRemoteConnection(): Promise<ConnectIdentity | undefined> {
  const items: Array<{ label: string; description: string; identity: ConnectIdentity }> = [];
  const seen = new Set<string>();
  for (const folder of getWorkspaceFolders() || []) {
    const configPath = getConfigPath(folder.uri.fsPath);
    if (!(await fse.pathExists(configPath))) {
      continue;
    }
    let configs: any[];
    try {
      configs = await readRawConfigsFromPath(configPath);
    } catch (error) {
      logger.warn(`skip config at ${configPath}: ${error.message}`);
      continue;
    }

    for (const config of configs) {
      const variants = config.profiles
        ? Object.values(config.profiles).map(profile => ({ ...config, ...(profile as any) }))
        : [config];
      for (const merged of variants) {
        if (merged.protocol === 'local') {
          continue;
        }
        const token = connectionToken(merged);
        if (seen.has(token)) {
          continue;
        }
        seen.add(token);
        items.push({
          label: token,
          description: merged.name || '',
          identity: {
            protocol: merged.protocol,
            host: merged.host,
            port: merged.port,
            username: merged.username,
          },
        });
      }
    }
  }

  if (items.length <= 0) {
    showInformationMessage(l10n.t('No sftp/ftp remote found in the current workspace.'));
    return;
  }

  const picked =
    items.length === 1
      ? items[0]
      : await window.showQuickPick(items, { placeHolder: l10n.t('Select a remote…') });

  return picked ? picked.identity : undefined;
}

// resolve the config a command should act on: an explicit uri (context menu,
// CodeLens), else the active editor, else the only config in the workspace,
// else ask
export async function resolveTargetService(
  uri: Uri | undefined,
  placeHolder: string
): Promise<FileService | undefined> {
  if (uri) {
    const service = getFileService(uri);
    if (service) {
      return service;
    }
  }

  const active = getActiveTextEditor();
  if (active && active.document) {
    const service = getFileService(active.document.uri);
    if (service) {
      return service;
    }
  }

  const services = getAllFileService();
  if (services.length <= 1) {
    return services[0];
  }

  const pick = await window.showQuickPick(
    services.map(service => ({
      label: service.name || service.workspace,
      description: service.workspace,
      service,
    })),
    { placeHolder }
  );
  return pick && pick.service;
}
