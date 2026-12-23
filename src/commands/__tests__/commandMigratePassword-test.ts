import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

let mockWorkspaceDir = '';
const mockShowConfirmMessage = jest.fn();
const mockShowInformationMessage = jest.fn();
const mockShowErrorMessage = jest.fn();
const mockShowQuickPick = jest.fn();
const mockStorePassword = jest.fn();

jest.mock('vscode', () => {
  const base = jest.requireActual('../../../__mocks__/vscode.js');
  return new Proxy(base, {
    get(target, key) {
      if (key === 'window') {
        return new Proxy(target.window, {
          get(win, winKey) {
            if (winKey === 'showQuickPick') {
              return (...args: any[]) => mockShowQuickPick(...args);
            }
            return win[winKey];
          },
        });
      }
      return target[key];
    },
  });
});
jest.mock('../../host', () => ({
  getWorkspaceFolders: () => [{ uri: { fsPath: mockWorkspaceDir } }],
  showConfirmMessage: (...args: any[]) => mockShowConfirmMessage(...args),
  showInformationMessage: (...args: any[]) => mockShowInformationMessage(...args),
  showErrorMessage: (...args: any[]) => mockShowErrorMessage(...args),
  showWarningMessage: jest.fn(),
}));
jest.mock('../../credentialStore', () => ({
  connectionToken: (id: any) =>
    `${id.protocol || 'sftp'}://${id.username}@${id.host}:${id.port ?? (id.protocol === 'ftp' ? 21 : 22)}`,
  storePassword: (...args: any[]) => mockStorePassword(...args),
}));
jest.mock('../abstract/createCommand', () => ({ checkCommand: (option: any) => option }));
jest.mock('../../logger', () => ({ __esModule: true, default: { warn: jest.fn() } }));

import migratePassword from '../commandMigratePassword';

const run = (...args: any[]) => migratePassword.handleCommand.apply({} as any, args);

const CONFIG = `[
  {
    "name": "测试环境",
    "protocol": "ftp",
    "host": "203.0.113.10",
    "port": 56021,
    "username": "deploy_dev",
    "password": "dev-secret",
    "context": "dist"
  },
  {
    "name": "正式环境",
    "protocol": "ftp",
    "host": "203.0.113.10",
    "port": 56021,
    "username": "deploy_prod",
    "context": "dist"
  }
]
`;

describe('SFTP: Migrate Plaintext Password', () => {
  let tmpDir: string;
  let configPath: string;

  beforeEach(async () => {
    jest.clearAllMocks();
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sftp-migrate-'));
    mockWorkspaceDir = tmpDir;
    configPath = path.join(tmpDir, '.vscode', 'sftp.json');
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, CONFIG, 'utf8');
    mockShowConfirmMessage.mockResolvedValue(true);
    mockStorePassword.mockResolvedValue(undefined);
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('finds plaintext passwords in entries sharing the same context and removes only that entry', async () => {
    await run();

    expect(mockShowQuickPick).not.toHaveBeenCalled();
    expect(mockStorePassword).toHaveBeenCalledWith(
      {
        protocol: 'ftp',
        host: '203.0.113.10',
        port: 56021,
        username: 'deploy_dev',
      },
      'dev-secret'
    );

    const updated = await fs.readFile(configPath, 'utf8');
    expect(updated).not.toContain('dev-secret');
    expect(updated).toContain('"name": "测试环境"');
    expect(updated).toContain('"name": "正式环境"');
    expect(mockShowErrorMessage).not.toHaveBeenCalled();
    expect(mockShowInformationMessage).toHaveBeenCalled();
  });

  it('reports when no plaintext password exists', async () => {
    await fs.writeFile(configPath, '[]', 'utf8');

    await run();

    expect(mockShowInformationMessage).toHaveBeenCalledWith(
      'No plaintext password found in sftp.json.'
    );
    expect(mockStorePassword).not.toHaveBeenCalled();
  });
});
