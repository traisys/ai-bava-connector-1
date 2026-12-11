import { clipboard, Menu, nativeImage, Tray, type BrowserWindow } from 'electron';
import type { ApiServerStatus } from '../../../shared/types/connector.cjs';

export interface ConnectorTrayHooks {
  iconPath: string;
  window: BrowserWindow;
  getApiStatus: () => ApiServerStatus;
  onStartApi: () => Promise<void>;
  onStopApi: () => Promise<void>;
  onQuit: () => void;
}

export class ConnectorTray {
  private readonly tray: Tray;

  constructor(private readonly hooks: ConnectorTrayHooks) {
    const icon = nativeImage.createFromPath(hooks.iconPath);
    this.tray = new Tray(icon);
    this.tray.on('click', () => this.showWindow());
    this.tray.on('double-click', () => this.showWindow());
    this.refresh();
  }

  private showWindow(): void {
    const { window } = this.hooks;
    if (window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  }

  refresh(): void {
    const status = this.hooks.getApiStatus();
    const stateLabel = status.running
      ? `API Running · ${status.host}:${status.port}`
      : 'API Stopped';
    this.tray.setToolTip(`AI Bava Connector — ${stateLabel}`);
    const menu = Menu.buildFromTemplate([
      { label: stateLabel, enabled: false },
      { type: 'separator' },
      { label: 'Open AI Bava Connector', click: () => this.showWindow() },
      {
        label: 'Copy API Base URL',
        click: () => clipboard.writeText(status.baseUrl),
      },
      { type: 'separator' },
      status.running
        ? { label: 'Stop Local API Server', click: () => { void this.hooks.onStopApi(); } }
        : { label: 'Start Local API Server', click: () => { void this.hooks.onStartApi(); } },
      { type: 'separator' },
      { label: 'Quit AI Bava Connector', click: () => this.hooks.onQuit() },
    ]);
    this.tray.setContextMenu(menu);
  }

  destroy(): void {
    if (!this.tray.isDestroyed()) this.tray.destroy();
  }
}
