jest.mock('vscode', () => {
  const { URI } = jest.requireActual('vscode-uri');
  return new Proxy(jest.requireActual('../../../__mocks__/vscode.js'), {
    get(target, key) {
      if (key === 'Uri') return URI;
      if (key === 'l10n') return jest.requireActual('../../../test/helper/vscodeL10n');
      return target[key];
    },
  });
});
jest.mock('fs/promises', () => ({
  readdir: jest.fn(),
  stat: jest.fn(async () => ({ size: 10 })),
}));
jest.mock('../../fileHandlers', () => ({ uploadFolder: jest.fn(async () => undefined) }));

import * as path from 'path';
import * as fs from 'fs/promises';
import * as vscode from 'vscode';
import { uploadFolder } from '../../fileHandlers';
import { TransferDirection } from '../../core';
import { runFolderUpload } from '../upload';
import type { HubEnvironment, HubRepo } from '../model';

const folder = '/ws/dist';
const repo: HubRepo = {
  id: '/ws',
  name: 'web',
  workspacePath: '/ws',
  configPath: '/ws/.vscode/sftp.json',
  environments: [],
  duplicateName: false,
};

const makeTask = (localFsPath: string, cancelled = false) => ({
  transferType: TransferDirection.LOCAL_TO_REMOTE,
  localFsPath,
  isCancelled: () => cancelled,
});

describe('runFolderUpload result accounting', () => {
  let listener: ((error: Error | null, task: any) => void) | undefined;
  let unsubscribe: jest.Mock;

  const makeEnv = (): HubEnvironment =>
    ({
      id: 'repo::0',
      title: 'dev',
      hasCustomTitle: true,
      duplicateTitle: false,
      configIndex: 0,
      config: { name: 'dev', remotePath: '/' },
      readOnly: false,
      workspacePath: '/ws',
      service: {
        id: 7,
        getConfig: () => ({ remotePath: '/', host: 'h', port: 22 }),
        afterTransfer: (fn: (error: Error | null, task: any) => void) => {
          listener = fn;
          return unsubscribe;
        },
      },
    } as unknown as HubEnvironment);

  beforeEach(() => {
    jest.clearAllMocks();
    listener = undefined;
    unsubscribe = jest.fn();
    (vscode.window as any).showWarningMessage = jest.fn(async () => '上传');
    (fs.readdir as jest.Mock).mockImplementation(async (dir: string) =>
      dir === folder
        ? [
            { name: 'index.html', isDirectory: () => false, isFile: () => true },
            { name: 'assets', isDirectory: () => true, isFile: () => false },
          ]
        : [{ name: 'app.js', isDirectory: () => false, isFile: () => true }]
    );
    (uploadFolder as jest.Mock).mockImplementation(async () => {
      // simulate task completion events from the Hub-owned FileService
      listener?.(null, makeTask(path.join(folder, 'index.html')));
      listener?.(new Error('boom'), makeTask(path.join(folder, 'assets', 'app.js')));
      // unrelated task from another folder must not be counted
      listener?.(null, makeTask('/ws/src/main.ts'));
    });
  });

  test('counts successes and failures from the Hub FileService and unsubscribes', async () => {
    const result = await runFolderUpload(folder, repo, makeEnv());

    expect(result).toEqual({ success: 1, failed: 1, cancelled: 0, skipped: 0 });
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  test('includes file count and total size in the confirmation dialog', async () => {
    await runFolderUpload(folder, repo, makeEnv());
    const message = (vscode.window as any).showWarningMessage.mock.calls[0][0];
    expect(message).toContain('共 2 个文件');
    expect(message).toContain('20 B');
  });

  test('forces atomic temp-file upload even when config omits useTempFile', async () => {
    await runFolderUpload(folder, repo, makeEnv());
    expect(uploadFolder).toHaveBeenCalledWith(expect.anything(), {
      manualFeedback: true,
      useTempFile: true,
    });
  });

  test('counts skipped files and cancellation accurately', async () => {
    (uploadFolder as jest.Mock).mockImplementation(async () => {
      listener?.(null, makeTask(path.join(folder, 'index.html')));
      listener?.(null, makeTask(path.join(folder, 'assets', 'app.js'), true));
    });

    const result = await runFolderUpload(folder, repo, makeEnv());
    expect(result.success).toBe(1);
    expect(result.cancelled).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.skipped).toBe(0);
  });
});
