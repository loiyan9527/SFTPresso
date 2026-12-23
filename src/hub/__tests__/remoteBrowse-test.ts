import { FileType } from '../../core';
import { listRemoteDirectory, remotePathFor, sanitizeSegments } from '../remoteBrowse';
import type { HubEnvironment } from '../model';

describe('sanitizeSegments', () => {
  test('accepts plain path segments', () => {
    expect(sanitizeSegments(['assets', 'img'])).toEqual(['assets', 'img']);
    expect(sanitizeSegments([])).toEqual([]);
  });

  test('rejects traversal, separators and control characters', () => {
    expect(sanitizeSegments(['..'])).toBeUndefined();
    expect(sanitizeSegments(['.', 'a'])).toBeUndefined();
    expect(sanitizeSegments(['a/b'])).toBeUndefined();
    expect(sanitizeSegments(['a\\b'])).toBeUndefined();
    expect(sanitizeSegments(['a\0b'])).toBeUndefined();
    expect(sanitizeSegments(undefined)).toBeUndefined();
  });
});

describe('remotePathFor', () => {
  test('joins the remote root with segments', () => {
    expect(remotePathFor('/var/www', ['assets', 'app.js'])).toBe('/var/www/assets/app.js');
    expect(remotePathFor('./', [])).toBe('./');
  });
});

describe('listRemoteDirectory', () => {
  const makeEnv = (list: jest.Mock): HubEnvironment =>
    ({
      id: 'repo::0',
      title: 'dev',
      hasCustomTitle: true,
      duplicateTitle: false,
      configIndex: 0,
      config: { name: 'dev' },
      service: {
        getConfig: () => ({ remotePath: '/var/www' }),
        getRemoteFileSystem: async () => ({ list }),
      },
    } as unknown as HubEnvironment);

  test('maps and sorts entries, skipping dot entries', async () => {
    const list = jest.fn(async () => [
      { name: '.', type: FileType.Directory, size: 0, mtime: 0, fspath: '/var/www/.' },
      { name: 'z.txt', type: FileType.File, size: 2048, mtime: 1766400000000, fspath: '/var/www/z.txt' },
      { name: 'assets', type: FileType.Directory, size: 0, mtime: 0, fspath: '/var/www/assets' },
      { name: 'a.txt', type: FileType.File, size: 10, mtime: 0, fspath: '/var/www/a.txt' },
    ]);
    const listing = await listRemoteDirectory(makeEnv(list), []);

    expect(list).toHaveBeenCalledWith('/var/www');
    expect(listing.entries.map(entry => entry.name)).toEqual(['assets', 'a.txt', 'z.txt']);
    expect(listing.entries[0].isDirectory).toBe(true);
    expect(listing.entries[0].sizeText).toBe('');
    expect(listing.entries[2].sizeText).toBe('2.0 KB');
    expect(listing.entries[2].modifiedText).toMatch(/^20\d{2}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(listing.summary).toContain('2 个文件');
    expect(listing.summary).toContain('1 个目录');
  });

  test('falls back to a Hub-owned service and reports invalid config', async () => {
    const env = {
      ...makeEnv(jest.fn()),
      service: undefined,
      config: { name: 'broken', remotePath: '/' },
      configIndex: 0,
      workspacePath: '/ws/a',
    } as unknown as HubEnvironment;
    await expect(listRemoteDirectory(env, [])).rejects.toThrow('Config validation fail');
  });
});
