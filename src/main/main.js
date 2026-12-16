const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const fs = require('fs');
const { testConnection, searchDirectory, testUserAuth } = require('./ldapService');
const { createProfileStore } = require('./profiles');
const { inspectCertificate } = require('./certInfo');
const { listGroups, runReport, toCsv } = require('./report');
const { createLogger } = require('./logger');

let logger;
let profiles;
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
const logFn = (level, msg) => logger.log(level, msg);
ipcMain.handle('ldap:search', (_e, opts) => searchDirectory(opts, logFn));
ipcMain.handle('ldap:userAuth', (_e, opts) => {
  logger.log('info', `User auth test for "${opts && opts.username}"`);
  return testUserAuth(opts, logFn);
});
ipcMain.handle('cert:inspect', (_e, opts) => inspectCertificate(opts, logFn));
ipcMain.handle('cert:save', async (_e, pem) => {
  const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: 'ldap-server.cer', filters: [{ name: 'Certificate', extensions: ['cer', 'pem'] }] });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, pem);
  return filePath;
});
ipcMain.handle('report:groups', (_e, opts) => listGroups(opts, logFn));
ipcMain.handle('report:run', (_e, opts) => {
  logger.log('info', `Report requested: attribute=${opts && opts.attribute} mode=${opts && opts.mode}`);
  return runReport(opts, logFn);
});
ipcMain.handle('report:exportCsv', async (_e, rows) => {
  const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: 'ldap-report.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, '\ufeff' + toCsv(rows)); // BOM so Excel reads UTF-8
  logger.log('info', `Report exported: ${rows.length} rows -> ${filePath}`);
  return filePath;
});
ipcMain.handle('profiles:list', () => profiles.list());
ipcMain.handle('profiles:save', (_e, { name, profile }) => profiles.save(name, profile));
ipcMain.handle('profiles:remove', (_e, name) => profiles.remove(name));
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
  profiles = createProfileStore(app.getPath('userData'));
  logger.log('info', `LDAP Utility ${app.getVersion()} started (${process.platform})`);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
