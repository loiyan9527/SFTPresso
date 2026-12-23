import { disposeHubFileServices, getHubFileService } from '../service';
import type { HubEnvironment } from '../model';

const makeEnv = (id: string, config: any): HubEnvironment =>
  ({
    id,
    title: config.name,
    hasCustomTitle: true,
    duplicateTitle: false,
    configIndex: 0,
    config,
    workspacePath: '/ws/a',
  } as unknown as HubEnvironment);

afterEach(() => {
  disposeHubFileServices();
});

describe('getHubFileService', () => {
  test('creates distinct services for environments sharing the same context', () => {
    const dev = makeEnv('/ws/a::0', {
      name: 'dev',
      context: 'dist',
      protocol: 'ftp',
      host: 'dev.example.com',
      username: 'u',
      remotePath: '/',
    });
    const prod = makeEnv('/ws/a::1', {
      name: 'prod',
      context: 'dist',
      protocol: 'ftp',
      host: 'prod.example.com',
      username: 'u',
      remotePath: '/',
    });

    const devService = getHubFileService(dev);
    const prodService = getHubFileService(prod);

    expect(devService).not.toBe(prodService);
    expect(devService.getConfig().host).toBe('dev.example.com');
    expect(prodService.getConfig().host).toBe('prod.example.com');
    expect(getHubFileService(dev)).toBe(devService);
  });

  test('rebuilds the service when the config changes', () => {
    const env = makeEnv('/ws/a::0', {
      name: 'dev',
      context: 'dist',
      protocol: 'ftp',
      host: 'old.example.com',
      username: 'u',
      remotePath: '/',
    });
    const first = getHubFileService(env);
    const updated = makeEnv(env.id, { ...env.config, host: 'new.example.com' });
    const second = getHubFileService(updated);

    expect(second).not.toBe(first);
    expect(second.getConfig().host).toBe('new.example.com');
  });
});
