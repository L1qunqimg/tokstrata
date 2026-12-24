const literal = (text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/**
 * 每行一条“原名 = 合并后的名字”，原名里的 * 代表任意内容，不分大小写。
 * 返回 { rules, invalid }；invalid 是看不懂的行号，从 1 数起。
 */
export function parseRules(text) {
  const rules = [];
  const invalid = [];
  String(text ?? '').split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    const at = line.indexOf('=');
    const from = line.slice(0, Math.max(0, at)).trim();
    const to = line.slice(at + 1).trim();
    if (!from || !to) invalid.push(i + 1);
    else rules.push({ pattern: new RegExp(`^${from.split('*').map(literal).join('.*')}$`, 'i'), to });
  });
  return { rules, invalid };
}
