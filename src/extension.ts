'use strict';
// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
import * as vscode from 'vscode';
import app from './app';
import initCommands from './initCommands';
import { reportError } from './helper';
import logger from './logger';
import fileActivityMonitor from './modules/fileActivityMonitor';
import { tryLoadConfigs } from './modules/config';
import {
  getAllFileService,
  createFileService,
  disposeFileService,
  refreshUploadOnSaveState,
} from './modules/serviceManager';
import { getWorkspaceFolders, setContextValue } from './host';
import TransferView from './modules/transferView';
import { HubViewProvider } from './hub/HubViewProvider';
import { registerHubCommands } from './hub/commands';
import { disposeHubFileServices } from './hub/service';
import { HubHistoryView } from './hub/historyView';
import TestConnectionCodeLensProvider from './modules/testConnectionCodeLensProvider';
import { CONGIF_FILENAME } from './constants';
import { setManagedStorePath } from './core/remote-client/hostKeyStore';
import { checkForLegacyExtensions } from './modules/legacyExtensionCheck';

async function setupWorkspaceFolder(dir) {
  // one folder's broken sftp.json must not keep the other folders from loading
  try {
    const configs = await tryLoadConfigs(dir);
    configs.forEach(config => {
      createFileService(config, dir);
    });
  } catch (error) {
    reportError(error);
  }
}

function setup(workspaceFolders: readonly vscode.WorkspaceFolder[]) {
  fileActivityMonitor.init();
  const pendingInits = workspaceFolders.map(folder => setupWorkspaceFolder(folder.uri.fsPath));

  return Promise.all(pendingInits);
}

// this method is called when your extension is activated
// your extension is activated the very first time the command is executed
export async function activate(context: vscode.ExtensionContext) {
  app.vscodeContext = context;

  // Host keys accepted here are written to a known_hosts file of our own rather
  // than to the user's ~/.ssh/known_hosts, which belongs to their ssh client.
  // Same format, so it stays readable with the usual tools.
  setManagedStorePath(vscode.Uri.joinPath(context.globalStorageUri, 'known_hosts').fsPath);

  try {
    initCommands(context);
  } catch (error) {
    reportError(error, 'initCommands');
  }

  try {
    checkForLegacyExtensions(context);
  } catch (error) {
    reportError(error, 'checkForLegacyExtensions');
  }

  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider(
      { pattern: `**/.vscode/${CONGIF_FILENAME}` },
      new TestConnectionCodeLensProvider()
    )
  );

  // Keep the SFTP activity bar visible even in workspaces without sftp.json,
  // so users can open Hub and create their first config from the palette.
  setContextValue('enabled', true);

  const workspaceFolders = getWorkspaceFolders();
  if (!workspaceFolders) {
    return;
  }
  let lastProfile = app.state.profile;
  app.state.subscribe(state => {
    setContextValue('hasProfiles', state.availableProfiles.length > 0);
    if (state.profile !== lastProfile) {
      lastProfile = state.profile;
      logger.info(`Using profile: ${state.profile ?? '(none)'}`);
      // the active profile decides which config a service resolves to
      getAllFileService().forEach(service => {
        service.invalidateConfigCache();
        // ...including its watcher settings, which are otherwise resolved once
        // at creation and never revisited
        service.reloadWatcher();
      });
    }

    if (app.hubView) {
      void app.hubView.refresh();
    }
  });
  // sftp.enabled is already set, so the views are visible: give them their providers before
  // loading configs, or a failed load leaves "no data provider registered" until a reload
  try {
    app.transferView = new TransferView(context);
    app.hubView = new HubViewProvider(context);
    app.hubHistoryView = new HubHistoryView(context);
    context.subscriptions.push(
      vscode.window.registerWebviewViewProvider(HubViewProvider.viewId, app.hubView),
      vscode.window.registerTreeDataProvider(HubHistoryView.viewId, app.hubHistoryView)
    );
    registerHubCommands(context, app.hubView);
  } catch (error) {
    reportError(error, 'views');
  }

  try {
    await setup(workspaceFolders);
    refreshUploadOnSaveState();
  } catch (error) {
    reportError(error);
  }

  if (app.hubView) {
    void app.hubView.refresh();
  }
}

export function deactivate() {
  fileActivityMonitor.destory();
  disposeHubFileServices();
  getAllFileService().forEach(disposeFileService);
}
