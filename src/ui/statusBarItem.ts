// SFTP Hub does not render upstream status bar items. This no-op shim keeps
// legacy transfer/config code that reports progress working without creating
// any status bar entries.
export default class StatusBarItem {
  static Status = { ok: 1, warn: 2, error: 3 };

  show() {}
  hide() {}
  dispose() {}
  getText() {
    return '';
  }
  isSpinning() {
    return false;
  }
  startSpinner() {}
  stopSpinner() {}
  showMsg(_text: string, _tooltip?: string | number, _hideAfterTimeout?: number) {}
  updateStatus(_status: number) {}
  reset() {}
}
