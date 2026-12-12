'use strict';

// Exposes the native file bridge to the app page. Each call returns { value } or { error };
// extension/native-fs.js turns errors back into DOMExceptions with the same names Chrome uses.
const { contextBridge, ipcRenderer, webFrame, webUtils } = require('electron');

const call = name => (...args) => ipcRenderer.invoke('native-fs:' + name, ...args);
const version = process.argv.find(arg => arg.startsWith('--memogochi-version='))?.split('=')[1];

contextBridge.exposeInMainWorld('memogochiNative', {
  version,
  platform: process.platform,
  getZoom: () => webFrame.getZoomFactor(),
  setZoom: factor => webFrame.setZoomFactor(factor),
  pickDirectory: call('pickDirectory'),
  pickFiles: call('pickFiles'),
  pickSave: call('pickSave'),
  grantDropped: call('grantDropped'),
  query: call('query'),
  stat: call('stat'),
  read: call('read'),
  list: call('list'),
  openFile: call('openFile'),
  openDirectory: call('openDirectory'),
  write: call('write'),
  remove: call('remove'),
  pathForFile: file => webUtils.getPathForFile(file)
});
