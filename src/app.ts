import { ExtensionContext } from 'vscode';
import { LRUCache } from 'lru-cache';
import StatusBarItem from './ui/statusBarItem';
import AppState from './modules/appState';
import TransferView from './modules/transferView';
import { HubViewProvider } from './hub/HubViewProvider';
import { HubHistoryView } from './hub/historyView';

interface App {
  vscodeContext: ExtensionContext;
  fsCache: LRUCache<string, string>;
  state: AppState;
  sftpBarItem: StatusBarItem;
  transferBarItem: StatusBarItem;
  transferView: TransferView;
  hubView: HubViewProvider;
  hubHistoryView: HubHistoryView;
}

const app: App = Object.create(null);

app.state = new AppState();
app.sftpBarItem = new StatusBarItem();
app.transferBarItem = new StatusBarItem();
app.fsCache = new LRUCache<string, string>({ max: 6 });

export default app;
