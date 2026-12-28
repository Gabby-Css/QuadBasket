'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const version = process.argv.find((a) => a.startsWith('--qb-version='))?.split('=')[1] ?? '1.0.0';
const platform = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux';

// Set by the main process: on Windows, or when a test points it at a made-up MetaTrader folder.
const mt5 = process.argv.includes('--qb-mt5');

contextBridge.exposeInMainWorld('QB_SHELL', { platform, version, ...(mt5 && { mt5: true }) });
contextBridge.exposeInMainWorld('QBNative', { post: (json) => ipcRenderer.send('qb', String(json)) });
