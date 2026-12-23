import { FileService } from '../core';
import { validateConfig } from '../modules/config';
import { getBasePath } from '../modules/serviceManager';
import type { HubEnvironment } from './model';

interface CachedService {
  signature: string;
  service: FileService;
}

// Upstream serviceManager keys services by their local baseDir, so multiple
// environments sharing the same `context` (e.g. dev/prod both mapping `dist`)
// collide there. Hub owns one FileService per environment instead.
const cache = new Map<string, CachedService>();

export function getHubFileService(env: HubEnvironment): FileService {
  if (env.service) {
    return env.service;
  }

  const signature = JSON.stringify(env.config);
  const cached = cache.get(env.id);
  if (cached && cached.signature === signature) {
    return cached.service;
  }

  if (cached) {
    cached.service.dispose();
  }

  const baseDir = getBasePath(env.config?.context, env.workspacePath);
  const service = new FileService(baseDir, env.workspacePath, env.config);
  service.setConfigValidator(validateConfig);
  cache.set(env.id, { signature, service });
  return service;
}

export function disposeHubFileServices(): void {
  cache.forEach(entry => entry.service.dispose());
  cache.clear();
}
