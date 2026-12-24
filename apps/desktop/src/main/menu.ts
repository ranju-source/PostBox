import { Menu, type MenuItemConstructorOptions } from 'electron';
import type { MenuCommand } from '../shared/channels.ts';

export function installMenu(send: (command: MenuCommand) => void, isDevelopment: boolean): void {
  const isMac = process.platform === 'darwin';
  const settings: MenuItemConstructorOptions = {
    label: 'Settings…',
    accelerator: 'CmdOrCtrl+,',
    click: () => send('settings'),
  };
  const separator: MenuItemConstructorOptions = { type: 'separator' };
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: 'Postbox',
            submenu: [
              { role: 'about' },
              separator,
              settings,
              separator,
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              separator,
              { role: 'quit' },
            ],
          } satisfies MenuItemConstructorOptions,
        ]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Request', accelerator: 'CmdOrCtrl+T', click: () => send('new-request') },
        { label: 'New Collection', click: () => send('new-collection') },
        { label: 'Save Request', accelerator: 'CmdOrCtrl+S', click: () => send('save-request') },
        { label: 'Close Request', accelerator: 'CmdOrCtrl+W', click: () => send('close-request') },
        separator,
        { label: 'Variables…', click: () => send('variables') },
        { label: 'Cookies…', click: () => send('cookies') },
        ...(isMac ? [] : [settings, separator, { role: 'quit' } as const]),
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        separator,
        { role: 'togglefullscreen' },
        ...(isDevelopment ? [separator, { role: 'reload' } as const, { role: 'toggleDevTools' } as const] : []),
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, ...(isMac ? [{ role: 'front' } as const] : [])],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
