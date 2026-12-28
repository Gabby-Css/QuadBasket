'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const version = process.argv.find((a) => a.startsWith('--qb-version='))?.split('=')[1] ?? '1.0.0';
const platform = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux';

contextBridge.exposeInMainWorld('QB_SHELL', { platform, version });
contextBridge.exposeInMainWorld('QBNative', { post: (json) => ipcRenderer.send('qb', String(json)) });
