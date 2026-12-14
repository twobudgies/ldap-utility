const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const fs = require('fs');
const { testConnection } = require('./ldapService');
const { createLogger } = require('./logger');

let logger;
const path = require('path');

function createWindow() {
  const win = new BrowserWindow({
    width: 1000,
    height: 720,
    title: 'LDAP Utility',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

ipcMain.handle('ldap:test', (_e, opts) => {
  // Never log the password.
  logger.log('info', `Test requested: connection="${opts && opts.connectionString}" bindDn="${(opts && opts.bindDn) || '(anonymous)'}"`);
  return testConnection(opts, (level, msg) => logger.log(level, msg));
});
ipcMain.handle('logs:read', () => ({ text: logger.read(), file: logger.file }));
ipcMain.handle('logs:clear', () => { logger.clear(); return true; });
ipcMain.handle('logs:openFolder', () => shell.openPath(logger.dir));
ipcMain.handle('logs:export', async () => {
  const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: 'ldap-utility.log' });
  if (canceled || !filePath) return false;
  fs.copyFileSync(logger.file, filePath);
  return filePath;
});

app.whenReady().then(() => {
  logger = createLogger(path.join(app.getPath('userData'), 'logs'));
  logger.log('info', `LDAP Utility ${app.getVersion()} started (${process.platform})`);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
