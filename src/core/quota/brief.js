import { t } from '../../shared/i18n/index.js';
import { toolName } from '../../shared/tools.js';

/** 托盘菜单和提示用的一行一个工具的写法，例如“Codex：5 小时剩 89%，每周剩 37%”。 */
export function limitLines(quotas, now = Date.now()) {
  const live = Object.values(quotas).flatMap((quota) => quota.windows).filter((window) => window.end > now);
  return [...Map.groupBy(live, ({ tool, group }) => [toolName(tool), group && t(`quota.group.${group}`)].filter(Boolean).join(' '))]
    .map(([name, windows]) => t('tray.limits', name, windows.map((window) => t('tray.limit', t(`quota.kind.${window.kind}`), 100 - window.used))));
}
