import { Menu, type BrowserWindow } from 'electron';

export function registerEditMenu(window: BrowserWindow, pageUrl: string): void {
  window.webContents.on('context-menu', (_event, params) => {
    if (window.isDestroyed() || window.webContents.getURL() !== pageUrl) return;
    if (!params.isEditable && !params.selectionText) return;
    const template: Electron.MenuItemConstructorOptions[] = [];
    if (params.isEditable) {
      template.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' });
    } else if (params.selectionText) {
      template.push({ role: 'copy' }, { role: 'selectAll' });
    }
    if (template.length) Menu.buildFromTemplate(template).popup({ window });
  });
}
