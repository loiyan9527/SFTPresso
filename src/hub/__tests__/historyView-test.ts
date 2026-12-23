jest.mock('vscode', () => {
  const base = jest.requireActual('../../../__mocks__/vscode.js');
  return new Proxy(base, {
    get(target, key) {
      if (key === 'TreeItem') {
        return class TreeItem {
          collapsibleState?: number;
          constructor(public label: string, collapsibleState?: number) {
            this.collapsibleState = collapsibleState;
          }
        };
      }
      if (key === 'ThemeIcon') {
        return class ThemeIcon {
          constructor(public id: string) {}
        };
      }
      if (key === 'EventEmitter') {
        return class EventEmitter {
          private listeners: Array<(data?: any) => void> = [];
          event = (listener: (data?: any) => void) => {
            this.listeners.push(listener);
            return { dispose: () => { this.listeners = this.listeners.filter(l => l !== listener); } };
          };
          fire(data?: any) { this.listeners.forEach(l => l(data)); }
          dispose() { this.listeners = []; }
        };
      }
      return target[key];
    },
  });
});

import * as vscode from 'vscode';
import { clearUploadHistory, pushUploadHistory, HubUploadRecord } from '../history';
import { HubHistoryView } from '../historyView';

const makeContext = (): any => {
  const store: Record<string, any> = {};
  return {
    subscriptions: [],
    workspaceState: {
      get: (key: string, fallback: any) => (key in store ? store[key] : fallback),
      update: (key: string, value: any) => {
        store[key] = value;
        return Promise.resolve();
      },
    },
  };
};

const record = (envTitle: string): HubUploadRecord => ({
  time: new Date().toISOString(),
  repoName: 'my-web-project',
  envTitle,
  folderPath: '/ws/dist',
  remotePath: '/',
  success: 3,
  failed: 0,
  cancelled: 0,
  skipped: 0,
});

describe('HubHistoryView', () => {
  test('shows an empty placeholder when no uploads exist', () => {
    const context = makeContext();
    const view = new HubHistoryView(context);
    const children = view.getChildren();
    expect(children).toHaveLength(1);
    expect(children[0].label).toBe('暂无上传记录');
  });

  test('reflects uploaded records and clears them', () => {
    const context = makeContext();
    const view = new HubHistoryView(context);
    const listener = jest.fn();
    context.subscriptions.push((view.onDidChangeTreeData as vscode.Event<any>)(listener));

    pushUploadHistory(context, record('测试环境'));
    pushUploadHistory(context, record('正式环境'));
    expect(view.getChildren().map(item => item.label)).toEqual([
      '上传 · 正式环境 · dist',
      '上传 · 测试环境 · dist',
    ]);
    expect(listener).toHaveBeenCalledTimes(2);

    clearUploadHistory(context);
    expect(view.getChildren()[0].label).toBe('暂无上传记录');
  });
});
