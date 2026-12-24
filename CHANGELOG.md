# Changelog

## 0.2.1

Fixes from a full review of 0.2.0. Updating is recommended, especially if you use the portable version.

**Fixed**

- Recounting or importing could drop a tool's older usage for a day if that tool had already deleted its logs. Each tool is now compared on its own, and the database is backed up before a full recount.
- Deleting a session in one of your tools could hide new usage for the rest of the day. Usage whose logs are gone is now stored separately, so it stays in your totals and new usage shows up right away.
- Opening the portable version while it was already running deleted files that the running copy needed.
- The daily price update could delay the first refresh by up to a minute. It now runs in the background. Usage saved before prices were available gets its cost once they arrive.
- If a refresh failed halfway, some days could stay incomplete. Every refresh now compares your data with the logs and fills in what is missing.
- After you turned on "Keep running after closing", an error in the part that reads your data lasted until you quit from the tray. It now restarts by itself.
- The per-turn chart left out Codex subagents. A Codex session that continues in a new file is now shown as one session.
- Claude limits were requested on every refresh, and a failed request cleared the last good result.
- With auto refresh set to 15 minutes or more, limit alerts came late while the window was open.
- Clicking a limit alert could do nothing if you waited a while.
- Hourly charts missed older days that came from an imported cache.
- Importing a newer Cursor cache had no effect after the first time. TokStrata now also picks up Cursor usage by itself when tokscale or Token Monitor has synced it.
- Usage from Grok Build in Cursor was missing. It is now read from Grok Build's log and counted as Cursor.
- Previous and next period could change the number of days shown, and "Last month" showed the wrong day if your history starts this month.
- The calendar showed a current streak for past ranges, and the month forecast was far too high early on the 1st.
- A large empty area appeared at the bottom when there were no limits to show.
- With two Antigravity limit groups, only one had its name.

**Changed**

- The trend chart marks the limit of the tool you filter to, not only Claude's.
- Session details say when the list only counts part of a session.
- The privacy section now says that session titles are stored and can contain the start of a prompt.
- The installer is about 10 MB smaller.

### 中文

完整审核 0.2.0 后的修正版，建议更新，尤其是在用免安装版的。

**修正**

- 重算或导入时，如果某个工具那天的日志已经被清理，它的旧用量可能丢掉。现在每个工具单独比较，大规模重算前还会先备份数据库。
- 在某个工具里删掉会话后，当天的新用量可能一直不显示。现在日志里已经没有的用量单独存，照样算进总数，新的马上显示。
- 免安装版开着时再打开一次，会删掉正在运行那份要用的文件。
- 每天更新价格会让第一次刷新多等最多一分钟，现在放到后台。存的时候还没有价格的用量，拿到价格后会补上费用。
- 刷新中途失败时，有些日子可能一直不完整。现在每次刷新都直接和日志比，缺什么补什么。
- 打开“关闭窗口后继续运行”后，读数据的部分出错会一直坏到从托盘退出，现在会自己重新启动。
- 每轮用量没有算进 Codex 的子代理。续写到新文件的 Codex 会话现在显示成一个会话。
- Claude 额度每次刷新都去查，查询失败还会清掉上一次的结果。
- 自动刷新设成 15 分钟以上时，窗口开着的话额度提醒会晚到。
- 额度提醒弹出一段时间后再点，可能没有反应。
- 导入旧缓存后，按小时的图里缺少更早的日子。
- Cursor 的缓存更新后再导入，不会生效。现在还会自动读取 tokscale 或 Token Monitor 同步下来的 Cursor 用量。
- Cursor 里 Grok Build 的用量之前没有统计。现在从它的运行日志里读，算在 Cursor 名下。
- 前后翻页有时会改变所选的天数；这个月才开始用的话，“上月”会显示错的日期。
- 日历在看过去的时间时也显示“现在连续几天”，1 号凌晨的月底预测大得离谱。
- 没有额度可显示时，窗口底部空出一大块。
- Antigravity 有两组额度时，只有一组写了名字。

**改动**

- 走势图会标出所筛工具的额度，不再只标 Claude 的。
- 列表只算了会话的一部分时，会话详情会说明。
- 隐私说明补充：会保存会话标题，里面可能有提问的开头。
- 安装包小了约 10 MB。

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
