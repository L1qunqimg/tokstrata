import { Menu, nativeImage, Tray } from 'electron';
import path from 'node:path';
import { PROJECT_ROOT } from '../core/paths.js';
import { limitLines } from '../core/quota/brief.js';
import { t } from '../shared/i18n/index.js';

/** Windows 的托盘提示最多 127 个字，放不下的整行去掉，不留半句。 */
function tooltip(lines) {
  let text = 'TokStrata';
  for (const line of lines) if (text.length + line.length < 127) text += `\n${line}`;
  return text;
}

function trayIcon() {
  if (process.platform === 'win32') return path.join(PROJECT_ROOT, 'assets', 'icon.ico');
  return nativeImage.createFromPath(path.join(PROJECT_ROOT, 'assets', 'icon.png')).resize({ width: 18, height: 18 });
}

export function createTray({ open, refresh, quit }) {
  const tray = new Tray(trayIcon());
  tray.on('click', open);
  return {
    update(quotas) {
      const lines = limitLines(quotas);
      tray.setToolTip(tooltip(lines));
      tray.setContextMenu(Menu.buildFromTemplate([
        ...(lines.length ? lines : [t('tray.none')]).map((label) => ({ label, enabled: false })),
        { type: 'separator' },
        { label: t('tray.open'), click: open },
        { label: t('tray.refresh'), click: refresh },
        { type: 'separator' },
        { label: t('tray.quit'), click: quit }
      ]));
    },
    destroy: () => tray.destroy()
  };
}
