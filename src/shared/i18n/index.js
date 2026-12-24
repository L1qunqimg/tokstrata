import en from './en.js';
import zh from './zh-CN.js';

/** 新增语言：照着 en.js 写一份，在这里登记。测试会检查有没有漏掉的条目。 */
export const LANGUAGES = { 'zh-CN': { name: '简体中文', messages: zh }, en: { name: 'English', messages: en } };

let current = 'zh-CN';

export const resolveLanguage = (setting, locale) => (Object.hasOwn(LANGUAGES, setting) ? setting : /^zh/i.test(locale ?? '') ? 'zh-CN' : 'en');
export const language = () => current;
export function setLanguage(id) { if (Object.hasOwn(LANGUAGES, id)) current = id; }

/** 条目可以是文字，也可以是接收参数的函数。 */
export function t(key, ...args) {
  const message = LANGUAGES[current].messages[key];
  return typeof message === 'function' ? message(...args) : message ?? key;
}
