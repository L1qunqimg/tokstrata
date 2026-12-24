# Changelog

## 0.2.0

The first version you can install without Node.js.

**New**

- Windows installer and portable version.
- Session details now show every turn: tokens, prompt, tools called. Works for Claude Code, Codex and Antigravity.
- Limits moved to their own strip under the timeline. If you are on pace to run out early, it shows when.
- Optional tray mode, so limit alerts keep working after you close the window.
- Enter monthly plan fees to compare them with API prices.
- Combine models with your own rules.
- Import history from an older data folder or a tokscale config folder.
- Previous and next period buttons, keyboard shortcuts, and search by tool or model.
- Calendar shows your longest streak and peak day, and heatmaps use the color of the tool you filter to.

**Fixed**

- Output did not include thinking tokens for Codex and Antigravity. Existing data is recounted once, in the background, after you update.
- Gemini models with `-n`, `-h` and `-p` suffixes were listed separately.
- Codex subagents appeared as untitled sessions. They now count toward the session that started them.
- WorkBuddy sessions had no titles.
- The daily price update could also make tokscale read the Cursor desktop sign-in and contact Cursor. All reports now run offline, and only public prices are downloaded.
- In narrower windows, header buttons could slide under the window controls and session titles were cut to one character.

### 中文

第一个不用装 Node.js 就能用的版本。

**新增**

- Windows 安装版和免安装版。
- 会话详情可以看每一轮：用了多少、问了什么、调用了哪些工具。支持 Claude Code、Codex 和 Antigravity。
- 额度单独放到时间轴下面一条。照现在的速度会提前用完时，显示大约几点用完。
- 可以收进系统托盘，关掉窗口后额度提醒照样有效。
- 填上订阅月费，和 API 价格比较。
- 可以自己写规则合并模型。
- 可以导入以前的数据文件夹，或者 tokscale 的配置文件夹。
- 前后翻页按钮和快捷键，会话可以按工具和模型搜。
- 日历显示最长连续天数和最高的一天，只看某个工具时热力图用它的颜色。

**修正**

- Codex 和 Antigravity 的输出漏算了思考 token。更新后会在后台把已有的数据重算一次。
- 带 `-n`、`-h`、`-p` 后缀的 Gemini 模型没有合并。
- Codex 的子代理显示成一堆未命名会话，现在算进派出它的会话。
- WorkBuddy 的会话没有标题。
- 每天更新价格时，tokscale 可能会顺手读取 Cursor 桌面版的登录信息并联网。现在统计一律离线，联网只下载公开的价格。
- 窗口较窄时，顶栏按钮会钻到系统按钮下面，会话标题只剩一个字。

## 0.1.0

Initial version, run from source only. 初版，只能从源码运行。
