jest.mock('vscode', () => {
  const { URI } = jest.requireActual('vscode-uri');
  return new Proxy(jest.requireActual('../../../__mocks__/vscode.js'), {
    get(target, key) {
      return key === 'Uri' ? URI : target[key];
    },
  });
});

import { HubPreviewProvider } from '../previewProvider';

describe('HubPreviewProvider', () => {
  test('labels the tab as read-only preview while preserving the file extension', () => {
    const provider = new HubPreviewProvider();
    const uri = provider.register('<h1>hi</h1>', 'index.html');

    expect(uri.scheme).toBe('sftphub');
    expect(uri.path).toContain('只读预览 · index.html');
    expect(uri.path.endsWith('.html')).toBe(true);
    expect(provider.provideTextDocumentContent(uri)).toBe('<h1>hi</h1>');
  });
});
