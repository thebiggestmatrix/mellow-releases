import { contextBridge, ipcRenderer } from 'electron';
import type { Bridge, PanelName, UiState } from '../shared/commands.ts';

const bridge: Bridge = {
  send: (command) => ipcRenderer.send('ui:command', command),
  onState: (listener) => {
    ipcRenderer.on('ui:state', (_event, state: UiState) => listener(state));
    ipcRenderer.send('ui:ready');
  },
  onFocusAddress: (listener) => {
    ipcRenderer.on('ui:focus-address', () => listener());
  },
  onEdge: (listener) => {
    ipcRenderer.on('ui:edge', (_event, isAtEdge: boolean) => listener(isAtEdge));
  },
  onCopied: (listener) => {
    ipcRenderer.on('ui:copied', () => listener());
  },
  onOpenPanel: (listener) => {
    ipcRenderer.on('ui:open-panel', (_event, name: PanelName, detail?: string) => listener(name, detail));
  },
  suggest: (text) => ipcRenderer.invoke('ui:suggest', text),
  ask: (text) => ipcRenderer.invoke('ui:ask', text),
  extensions: (action) => ipcRenderer.invoke('ui:extensions', action),
  history: (request) => ipcRenderer.invoke('ui:history', request),
  imports: (action) => ipcRenderer.invoke('ui:imports', action),
  isDefault: () => ipcRenderer.invoke('ui:is-default'),
  attach: (files) => ipcRenderer.invoke('ui:attach', files),
  shareSources: () => ipcRenderer.invoke('ui:share-sources'),
  siteData: (action) => ipcRenderer.invoke('ui:site-data', action),
};

contextBridge.exposeInMainWorld('mellow', bridge);
