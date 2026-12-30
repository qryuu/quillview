import { Menu, type MenuItemConstructorOptions } from 'electron';
import {
  SUPPORTED_LOCALES,
  translate,
  type LocaleId,
  type LocaleSetting,
} from '../shared/i18n';
import type { MenuCommand } from '../shared/ipc';

export interface AppMenuHandlers {
  onCommand: (command: MenuCommand) => void;
  onSelectLocale: (locale: LocaleSetting) => void;
}

export function buildApplicationMenu(
  locale: LocaleId,
  localeSetting: LocaleSetting,
  handlers: AppMenuHandlers,
  platform: NodeJS.Platform = process.platform
): Menu {
  const isMac = platform === 'darwin';
  const t = (key: Parameters<typeof translate>[1]) => translate(locale, key);

  const languageSubmenu: MenuItemConstructorOptions[] = [
    {
      label: t('menu.languageAuto'),
      type: 'radio',
      checked: localeSetting === 'auto',
      click: () => handlers.onSelectLocale('auto'),
    },
    { type: 'separator' },
    ...SUPPORTED_LOCALES.map(
      (opt): MenuItemConstructorOptions => ({
        label: opt.nativeLabel,
        type: 'radio',
        checked: localeSetting === opt.id,
        click: () => handlers.onSelectLocale(opt.id),
      })
    ),
  ];

  const template: MenuItemConstructorOptions[] = [];

  if (isMac) {
    template.push({
      label: 'QuillView',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        {
          label: t('menu.settings'),
          accelerator: 'CmdOrCtrl+,',
          click: () => handlers.onCommand('open-settings'),
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit', label: t('menu.quit') },
      ],
    });
  }

  template.push(
    {
      label: t('menu.file'),
      submenu: [
        {
          label: t('menu.openFolder'),
          accelerator: 'CmdOrCtrl+O',
          click: () => handlers.onCommand('open-folder'),
        },
        {
          label: t('menu.save'),
          accelerator: 'CmdOrCtrl+S',
          click: () => handlers.onCommand('save-active-tab'),
        },
        {
          label: t('menu.closeTab'),
          accelerator: 'CmdOrCtrl+W',
          click: () => handlers.onCommand('close-active-tab'),
        },
        ...(!isMac
          ? [
              { type: 'separator' as const },
              {
                label: t('menu.settings'),
                accelerator: 'CmdOrCtrl+,',
                click: () => handlers.onCommand('open-settings'),
              },
              { type: 'separator' as const },
              { role: 'quit' as const, label: t('menu.quit') },
            ]
          : []),
      ],
    },
    {
      label: t('menu.edit'),
      submenu: [
        { role: 'undo', label: t('menu.undo') },
        { role: 'redo', label: t('menu.redo') },
        { type: 'separator' },
        { role: 'cut', label: t('menu.cut') },
        { role: 'copy', label: t('menu.copy') },
        { role: 'paste', label: t('menu.paste') },
        { role: 'selectAll', label: t('menu.selectAll') },
      ],
    },
    {
      label: t('menu.view'),
      submenu: [
        {
          label: t('menu.toggleSidebar'),
          accelerator: 'CmdOrCtrl+B',
          click: () => handlers.onCommand('toggle-sidebar'),
        },
        {
          label: t('menu.toggleInspector'),
          accelerator: 'CmdOrCtrl+I',
          click: () => handlers.onCommand('toggle-inspector'),
        },
        {
          label: t('menu.toggleDiff'),
          accelerator: 'CmdOrCtrl+Shift+D',
          click: () => handlers.onCommand('toggle-diff'),
        },
        {
          label: t('menu.toggleTheme'),
          click: () => handlers.onCommand('toggle-theme'),
        },
        { type: 'separator' },
        { role: 'zoomIn', label: t('menu.zoomIn') },
        { role: 'zoomOut', label: t('menu.zoomOut') },
        { role: 'resetZoom', label: t('menu.resetZoom') },
        { type: 'separator' },
        { role: 'toggleDevTools', label: t('menu.toggleDevTools') },
      ],
    },
    {
      label: t('menu.language'),
      submenu: languageSubmenu,
    },
    {
      label: t('menu.window'),
      submenu: [
        { role: 'minimize', label: t('menu.minimize') },
        { role: 'close', label: t('menu.closeWindow') },
      ],
    },
    {
      label: t('menu.help'),
      submenu: [
        {
          label: t('menu.showMcpConfig'),
          click: () => handlers.onCommand('show-mcp-config'),
        },
      ],
    }
  );

  return Menu.buildFromTemplate(template);
}
