# Changelog

## 0.3.1

A year in review for the share card, plus fixes for how usage is kept when logs disappear and for damaged logs.

**Added**

- Year in review, a second layout for the share card: monthly strata, your top tools and top models, active days, longest streak and busiest day. It always covers a whole year, whatever range is selected. In January it opens on last year, and you can switch when there is more than one year of data. It shows model names, but never project names, session titles or prompts. Exact dates and shares under the main numbers are off by default, like cost.

**Fixed**

- For tools whose logs have no session ID, such as Cursor, usage that disappeared and came back within the same hour was counted twice. New usage in that hour may now be counted low instead.
- Syncing from the command line while the app was writing could fail at once with "database is locked". It now waits.
- Importing data saved by a newer version could stop your older days from being recounted.
- Importing now also fills in a missing project or main session when the session already has a title.
- One damaged line, an empty title or an invalid time in a log could hide a session title or break its turn details.
- Settings and backups are written to a temporary file first, so an interruption cannot leave half a file.
- Text in exported CSV files that starts with spaces or a line break followed by a formula is no longer run by Excel.

### 中文

战报新增年度总结，另外修正了日志消失后怎么保住用量、日志损坏时怎么读等一批问题。

**新增**

- 战报多了“年度总结”版式：月度地层、主力工具、主力模型、活跃天数、最长连续和最高的一天。不管现在选的是哪段时间，都用整年的数据。一月里默认给去年的，数据不止一年时可以换年份。图上有模型名，没有项目名、会话标题和提问。几个主要数字下面的具体日期和占比，跟费用一样默认不显示。

**修正**

- 日志里没有会话编号的工具（比如 Cursor），用量消失后一小时内又回来，会算两次。现在不会了，代价是那个小时里的新用量可能少算。
- 程序正在写数据库时用命令行同步，可能马上报“database is locked”。现在会等一会儿。
- 导入新版本存的数据后，自己这边旧的日子可能不再重算。
- 导入时，已经有标题的会话也会补上缺的项目和主会话。
- 日志里有一行坏了、标题是空的或时间不对时，可能看不到会话标题或逐轮明细。
- 设置和备份先写到临时文件再换过去，中途断掉也不会留下半个文件。
- 导出的 CSV 里，前面带空格或换行的公式也不会被 Excel 执行了。

## 0.3.0

New styles, a new chart and a share card, plus many fixes to the interface. How usage is counted has not changed.

**Added**

- Three styles in Settings, each with a light and a dark version: Slate (the default), Core and Ink. Core adds textures to the four main colors in the chart.
- Strata, a new chart that averages seven days around each day, leaving out today until it is over, and shows how each layer grows or shrinks.
- Share card: an image of the current range to save or copy. It never includes project names, session titles or prompts, and cost is off by default.
- Tool icons, which you can turn off in Settings.
- A line about today: how much you have used so far and, once it passes a usual day, how many times that is.
- After you select a day or week in a chart, a button takes you back to the range you started from.
- TokStrata opens with the preset range, chart, colors and measure you used last. A range you dragged yourself is not kept, so it opens on This month.
- Session details list how many times each kind of tool was called.

**Changed**

- Tools other than Claude Code, Codex, Antigravity and WorkBuddy were all gray. The three you use most now have their own colors.
- Limit bars show in a lighter color where you are heading by the time they reset. This replaces the small vertical mark.
- The limit in the trend chart now marks only which days it covers. The filled part looked like a date.
- When the chart is colored by model or project, the matching list uses the same colors.
- The trend chart uses more of its height. When it groups days by week, a first or last week that is not complete is lighter.
- The four token types are easier to tell apart, and cache reads no longer stand out the most.
- The line about plan fees now says that it only counts tools with a fee.
- The usage page link in the limits strip is now the ↗ next to the tool name.
- When no tool is selected, Rhythm and Calendar are tinted instead of plain gray, except in Ink.
- The top bar stays in place while the page scrolls, and has a tidy second row in narrow windows.
- Settings that are on or off are now switches, and the time zone menu uses the full width.

**Fixed**

- The Close button in session details and Settings was hidden under the Windows caption buttons, so clicking it could maximize the window.
- In narrow windows with no data yet, the message covered Refresh and Settings.
- The chart was drawn slightly too small when the window first opened.
- Keyboard focus was lost every time the window redrew, at least once a minute. It now stays in place, except in the lists when new data arrives.
- Changing the time zone could move a range you had dragged by a few days, or reset it to today.
- An empty chart showed an axis of 0, 1, 1, 1, and the axis was wrong for very small costs.
- In the cost view, models without a price were always marked as new.
- Hovering over a chart put a gray layer on top of the bars.
- Every supported tool now shows its proper name. Most of them used to show an internal ID, such as `roocode`.

### 中文

新增界面风格、地层图和战报，另外修正了很多界面问题。用量的统计方法没有变。

**新增**

- 设置里可以选三种风格，每种都有浅色和深色：岩板（默认）、岩芯、墨。岩芯给图上主要的四种颜色加了纹理。
- 地层图：每天取前后共 7 天的平均，看各层的厚薄怎么变。今天还没过完，不算在内。
- 战报：把现在选的这段时间生成一张图，可以保存或复制。图上没有项目名、会话标题和提问，费用默认不显示。
- 工具图标，可以在设置里关掉。
- 单独说今天用了多少；超过平时一整天时，会写是几倍。
- 在图上点进某一天或某一周以后，有按钮回到最初的范围。
- 打开时接着用上次的快捷范围、图表、上色方式和统计口径。自己拖出来的范围不记，会回到“本月”。
- 会话详情里列出每种工具各调用了多少次。

**改动**

- Claude Code、Codex、Antigravity、WorkBuddy 以外的工具以前都是灰色，现在用得最多的三个有自己的颜色。
- 额度条用浅色画出照现在的速度、到刷新时会用到哪里，代替原来的小竖线。
- 走势图上的额度只标它管哪几天，不再画用掉的比例，那段长度容易被看成日期。
- 图按模型或项目上色时，下面对应的列表用同一组颜色。
- 走势图的柱子更高；按周合并时，首尾不满一周的画淡一些。
- 四种 token 成分更容易分辨，占比最大的缓存读取不再最抢眼。
- 订阅费那句写明只算填了月费的工具。
- 额度栏的“官方用量页”改成工具名旁边的 ↗。
- 没选工具时，作息和日历带一点颜色，不再是灰白的；“墨”除外。
- 往下滚时顶栏不动，窄窗口时整齐地排成两行。
- 设置里的勾选框改成开关，时区菜单改成整行宽。

**修正**

- 会话详情和设置里的“关闭”被 Windows 的窗口按钮盖住，点它可能会把窗口最大化。
- 窗口较窄又还没有数据时，提示文字盖住了“刷新”和“设置”。
- 刚打开窗口时，图会整体偏小一圈。
- 界面每次重画都会丢掉键盘焦点，至少每分钟一次。现在会放回原处，列表在读到新数据时除外。
- 换时区后，自己拖出来的日期范围可能会移动几天，或者变成今天。
- 图上没有用量时，纵轴会写成 0、1、1、1；费用很小时，纵轴的刻度也不对。
- 看费用时，没有标价的模型总是标成“新”。
- 鼠标放在图上时，柱子会蒙上一层灰。
- 支持的工具都显示正式名字了，以前大部分显示的是内部编号，比如 `roocode`。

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
