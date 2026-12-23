import * as vscode from 'vscode';

export const HUB_PREVIEW_SCHEME = 'sftphub';

/** Serves read-only virtual documents for remote files opened from SFTP Hub. */
export class HubPreviewProvider implements vscode.TextDocumentContentProvider {
  private readonly contents = new Map<string, string>();
  private counter = 0;

  register(content: string, name: string): vscode.Uri {
    // Keep the extension at the end of the label so VS Code still detects the
    // language (e.g. HTML) and shows syntax highlighting in the read-only tab.
    const label = `只读预览 · ${name}`;
    const uri = vscode.Uri.from({
      scheme: HUB_PREVIEW_SCHEME,
      path: `/${++this.counter}/${label}`,
    });
    this.contents.set(uri.toString(), content);
    return uri;
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.contents.get(uri.toString()) ?? '';
  }
}

export default HubPreviewProvider;
