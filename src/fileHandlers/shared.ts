import type { UResource, FileService } from '../core';

// SFTP Hub refreshes its own view after transfers; the upstream Remote
// Explorer no longer exists, so this hook is intentionally a no-op.
export function refreshRemoteExplorer(_target: UResource, _isDirectory: FileService | boolean) {}
