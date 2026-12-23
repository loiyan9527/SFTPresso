import * as path from 'path';
import {
  buildHubTree,
  findEnvironment,
  findRepoForFolder,
  HubWorkspaceFolder,
  resolveUploadFolder,
} from '../model';

const folder = (name: string, fsPath: string): HubWorkspaceFolder => ({ name, uri: { fsPath } });

describe('buildHubTree', () => {
  test('maps workspace folders and their sftp.json entries to repos and environments', async () => {
    const folders = [folder('项目 A', '/ws/a'), folder('项目 B', '/ws/b')];
    const loadConfigs = jest.fn(async (workspacePath: string) =>
      workspacePath === '/ws/a'
        ? [{ name: '开发环境', host: 'dev.example.com' }, { name: '正式环境', host: 'prod.example.com' }]
        : [{ host: 'b.example.com' }]
    );

    const tree = await buildHubTree(folders, loadConfigs);
    expect(tree.repos).toHaveLength(2);
    expect(tree.repos[0].environments.map(env => env.title)).toEqual(['开发环境', '正式环境']);
    expect(tree.repos[0].environments.every(env => env.hasCustomTitle)).toBe(true);
    expect(tree.repos[1].environments[0].title).toBe('b.example.com');
    expect(tree.repos[1].environments[0].hasCustomTitle).toBe(false);
    expect(tree.repos[1].environments[0].readOnly).toBe(false);
    expect(tree.warnings).toEqual([]);
  });

  test('distinguishes repos with the same basename and warns', async () => {
    const folders = [folder('web', '/ws/team-a/web'), folder('web', '/ws/team-b/web')];
    const tree = await buildHubTree(folders, async () => [{ name: 'dev' }]);

    expect(tree.repos.map(repo => repo.id)).toEqual([
      path.normalize('/ws/team-a/web'),
      path.normalize('/ws/team-b/web'),
    ]);
    expect(tree.repos.every(repo => repo.duplicateName)).toBe(true);
    expect(tree.warnings).toHaveLength(2);
    expect(tree.warnings[0]).toContain('同名仓库');
  });

  test('flags duplicate environment titles within the same repo only', async () => {
    const folders = [folder('a', '/ws/a'), folder('b', '/ws/b')];
    const loadConfigs = async (workspacePath: string) =>
      workspacePath === '/ws/a'
        ? [{ name: '测试环境' }, { name: '测试环境' }, { name: '正式环境' }]
        : [{ name: '测试环境' }];

    const tree = await buildHubTree(folders, loadConfigs);
    expect(tree.repos[0].environments.map(env => env.duplicateTitle)).toEqual([true, true, false]);
    expect(tree.repos[1].environments[0].duplicateTitle).toBe(false);
    expect(tree.warnings).toHaveLength(1);
    expect(tree.warnings[0]).toContain('测试环境');
  });

  test('captures config parse errors without blocking other repos', async () => {
    const folders = [folder('broken', '/ws/broken'), folder('ok', '/ws/ok')];
    const loadConfigs = async (workspacePath: string) => {
      if (workspacePath === '/ws/broken') {
        throw new Error('Failed to parse /ws/broken/.vscode/sftp.json');
      }
      return [{ name: 'dev' }];
    };

    const tree = await buildHubTree(folders, loadConfigs);
    expect(tree.repos[0].configError).toContain('Failed to parse');
    expect(tree.repos[0].environments).toHaveLength(0);
    expect(tree.repos[1].environments).toHaveLength(1);
    expect(tree.warnings).toHaveLength(1);
  });

  test('keeps every environment with its workspace path even when contexts collide', async () => {
    const folders = [folder('a', '/ws/a')];
    const configs = [
      { name: 'dev', context: 'dist', host: 'dev.example.com', hub: { readOnly: true, uploadFolder: 'dist' } },
      { name: 'prod', context: 'dist', host: 'prod.example.com' },
    ];

    const tree = await buildHubTree(folders, async () => configs);
    expect(tree.repos[0].environments).toHaveLength(2);
    expect(tree.repos[0].environments.map(env => env.title)).toEqual(['dev', 'prod']);
    expect(tree.repos[0].environments.every(env => env.workspacePath === '/ws/a')).toBe(true);
    expect(tree.repos[0].environments.map(env => env.readOnly)).toEqual([true, false]);
    expect(tree.repos[0].environments.map(env => env.uploadFolder)).toEqual(['dist', undefined]);
    expect(resolveUploadFolder(tree.repos[0], tree.repos[0].environments[0])).toBe(
      path.resolve('/ws/a', 'dist')
    );
    expect(resolveUploadFolder(tree.repos[0], tree.repos[0].environments[1])).toBeUndefined();
  });
});

describe('lookup helpers', () => {
  test('findEnvironment returns the repo and environment for an id', async () => {
    const tree = await buildHubTree([folder('a', '/ws/a')], async () => [{ name: 'dev' }]);
    const found = findEnvironment(tree, tree.repos[0].environments[0].id);
    expect(found?.repo.name).toBe('a');
    expect(found?.env.title).toBe('dev');
    expect(findEnvironment(tree, 'missing')).toBeUndefined();
  });

  test('findRepoForFolder picks the longest matching workspace path', async () => {
    const tree = await buildHubTree(
      [folder('root', '/ws'), folder('nested', '/ws/nested')],
      async () => []
    );
    expect(findRepoForFolder(tree, '/ws/nested/src')?.name).toBe('nested');
    expect(findRepoForFolder(tree, '/ws/other')?.name).toBe('root');
    expect(findRepoForFolder(tree, '/elsewhere')).toBeUndefined();
  });
});
