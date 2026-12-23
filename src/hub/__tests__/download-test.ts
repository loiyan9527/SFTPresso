import { Readable } from 'stream';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs/promises';
import { FileType } from '../../core';
import { downloadRemoteToLocal, findExistingDownloadTargets } from '../download';
import type { HubEnvironment } from '../model';

const makeEnv = (remoteFs: any): HubEnvironment =>
  ({
    id: 'repo::0',
    title: 'dev',
    hasCustomTitle: true,
    duplicateTitle: false,
    configIndex: 0,
    config: { name: 'dev' },
    readOnly: false,
    workspacePath: '/ws/a',
    service: {
      getConfig: () => ({ remotePath: '/var/www' }),
      getRemoteFileSystem: async () => remoteFs,
    },
  } as unknown as HubEnvironment);

describe('downloadRemoteToLocal', () => {
  let localRoot: string;

  beforeEach(async () => {
    localRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'sftphub-dl-'));
  });

  afterEach(async () => {
    await fs.rm(localRoot, { recursive: true, force: true });
  });

  test('recursively downloads a remote directory into the chosen local folder', async () => {
    const remoteFs = {
      lstat: async (p: string) => ({ type: FileType.Directory, size: 0, mtime: 0, fspath: p }),
      list: async (dir: string) =>
        dir === '/var/www/assets'
          ? [{ name: 'app.js', type: FileType.File, fspath: '/var/www/assets/app.js' }]
          : [
              { name: 'assets', type: FileType.Directory, fspath: '/var/www/assets' },
              { name: 'index.html', type: FileType.File, fspath: '/var/www/index.html' },
            ],
      get: async (p: string) =>
        p.endsWith('app.js') ? Readable.from([Buffer.from('console.log(1)')]) : Readable.from([Buffer.from('<h1>hi</h1>')]),
    };

    const result = await downloadRemoteToLocal(makeEnv(remoteFs), [], localRoot);
    expect(result.files).toBe(2);
    expect(await fs.readFile(path.join(localRoot, 'index.html'), 'utf8')).toBe('<h1>hi</h1>');
    expect(await fs.readFile(path.join(localRoot, 'assets', 'app.js'), 'utf8')).toBe('console.log(1)');
  });

  test('downloads a single remote file into the chosen local folder', async () => {
    const remoteFs = {
      lstat: async (p: string) => ({ type: FileType.File, size: 5, mtime: 0, fspath: p }),
      get: async () => Readable.from([Buffer.from('hello')]),
    };

    const result = await downloadRemoteToLocal(makeEnv(remoteFs), ['index.html'], localRoot);
    expect(result.files).toBe(1);
    expect(await fs.readFile(path.join(localRoot, 'index.html'), 'utf8')).toBe('hello');
  });

  test('retries a transient error and leaves no .part file', async () => {
    let calls = 0;
    const remoteFs = {
      lstat: async (p: string) => ({ type: FileType.File, size: 5, mtime: 0, fspath: p }),
      get: async () => {
        calls++;
        if (calls === 1) {
          throw Object.assign(new Error('reset'), { code: 'ECONNRESET' });
        }
        return Readable.from([Buffer.from('hello')]);
      },
    };

    const result = await downloadRemoteToLocal(makeEnv(remoteFs), ['index.html'], localRoot);
    expect(calls).toBe(2);
    expect(result.files).toBe(1);
    expect(result.failed).toBe(0);
    expect(await fs.readFile(path.join(localRoot, 'index.html'), 'utf8')).toBe('hello');
    expect(await fs.readdir(localRoot)).toEqual(['index.html']);
  });

  test('reports per-file failures and cleans up failed .part files', async () => {
    const remoteFs = {
      lstat: async (p: string) => ({ type: FileType.Directory, size: 0, mtime: 0, fspath: p }),
      list: async () => [
        { name: 'ok.txt', type: FileType.File, fspath: '/var/www/ok.txt' },
        { name: 'bad.txt', type: FileType.File, fspath: '/var/www/bad.txt' },
      ],
      get: async (p: string) =>
        p.endsWith('bad.txt')
          ? Promise.reject(new Error('Permission denied'))
          : Readable.from([Buffer.from('ok')]),
    };

    const result = await downloadRemoteToLocal(makeEnv(remoteFs), [], localRoot);
    expect(result.files).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.errors[0]).toContain('bad.txt');
    expect(await fs.readdir(localRoot)).toEqual(['ok.txt']);
  });

  test('detects local files that a download would overwrite', async () => {
    await fs.writeFile(path.join(localRoot, 'index.html'), 'old');
    const remoteFs = {
      lstat: async (p: string) => ({ type: FileType.Directory, size: 0, mtime: 0, fspath: p }),
      list: async () => [
        { name: 'index.html', type: FileType.File, fspath: '/var/www/index.html' },
        { name: 'app.js', type: FileType.File, fspath: '/var/www/app.js' },
      ],
    };

    const existing = await findExistingDownloadTargets(makeEnv(remoteFs), [], localRoot);
    expect(existing).toEqual(['index.html']);
  });

  test('rejects traversal in remote segments', async () => {
    await expect(downloadRemoteToLocal(makeEnv({}), ['..'], localRoot)).rejects.toThrow('无效的远程路径');
  });
});
