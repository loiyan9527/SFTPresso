jest.mock('vscode', () => {
  const { URI } = jest.requireActual('vscode-uri');
  const base = jest.requireActual('../../../__mocks__/vscode.js');
  const l10n = jest.requireActual('../../../test/helper/vscodeL10n');
  return new Proxy(base, {
    get(target, key) {
      if (key === 'Uri') return URI;
      if (key === 'l10n') return l10n;
      return target[key];
    },
  });
});
jest.mock('fs/promises', () => ({ readdir: jest.fn(), stat: jest.fn(async () => ({ size: 10 })) }));
jest.mock('../../fileHandlers', () => ({ uploadFolder: jest.fn(async () => undefined) }));
jest.mock('../../modules/serviceManager', () => ({
  onTransferEvent: jest.fn(() => ({ dispose: jest.fn() })),
}));

import * as path from 'path';
import * as fs from 'fs/promises';
import * as vscode from 'vscode';
import { uploadFolder } from '../../fileHandlers';
import { buildHubUploadContext, confirmUploadEnabled, runFolderUpload } from '../upload';
import type { HubEnvironment, HubRepo } from '../model';

const makeEnv = (config: any = {}): HubEnvironment =>
  ({
    id: 'repo::0',
    title: 'dev',
    hasCustomTitle: true,
    duplicateTitle: false,
    configIndex: 0,
    config: { name: 'dev', ...config },
    service: {
      id: 7,
      getConfig: () => ({ remotePath: '/var/www', host: 'example.com', port: 22 }),
    },
  } as unknown as HubEnvironment);

const repo: HubRepo = {
  id: '/ws/a',
  name: '项目 A',
  workspacePath: '/ws/a',
  configPath: '/ws/a/.vscode/sftp.json',
  environments: [],
  duplicateName: false,
};

beforeEach(() => {
  jest.clearAllMocks();
  vscode.window.showWarningMessage = jest.fn(async () => '上传');
});

describe('confirmUploadEnabled', () => {
  test('defaults to true and respects hub.confirmUpload: false', () => {
    expect(confirmUploadEnabled(makeEnv())).toBe(true);
    expect(confirmUploadEnabled(makeEnv({ hub: { confirmUpload: true } }))).toBe(true);
    expect(confirmUploadEnabled(makeEnv({ hub: { confirmUpload: false } }))).toBe(false);
  });
});

describe('buildHubUploadContext', () => {
  test('maps folder contents directly onto remotePath without the folder name', () => {
    const ctx = buildHubUploadContext('/ws/a/dist', makeEnv());
    expect(ctx.config.remotePath).toBe('/var/www');
    expect(ctx.target.localFsPath).toBe(path.normalize('/ws/a/dist'));
    expect(ctx.target.remoteFsPath).toBe('/var/www');
  });
});

describe('runFolderUpload', () => {
  test('blocks uploads when the environment is read-only', async () => {
    (fs.readdir as jest.Mock).mockResolvedValue([{ name: 'a.txt', isDirectory: () => false }]);
    const env = { ...makeEnv(), readOnly: true } as HubEnvironment;
    const result = await runFolderUpload('/ws/a/dist', repo, env);

    expect(result.error).toContain('只读模式');
    expect(uploadFolder).not.toHaveBeenCalled();
  });

  test('reports an empty folder without starting a transfer', async () => {
    (fs.readdir as jest.Mock).mockResolvedValue([]);
    const result = await runFolderUpload('/ws/a/empty', repo, makeEnv());

    expect(result).toEqual({
      success: 0,
      failed: 0,
      cancelled: 0,
      skipped: 0,
      error: '所选文件夹没有可上传内容',
    });
    expect(uploadFolder).not.toHaveBeenCalled();
  });
});
