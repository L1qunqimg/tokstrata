# TokStrata 项目说明（给各个 agent 看）

本机 AI 编程工具的 token 用量大面板。Electron 窗口加原生 ES 模块，没有构建步骤，不用框架。

## 命令（PowerShell）
- `npm start`：打开程序
- `npm run demo`：用示例数据在浏览器里看界面，地址 http://127.0.0.1:4173
- `npm run sync`：不开窗口，同步一次并打印总数，用来核对数据；后面加 `-- Asia/Shanghai` 可以指定时区
- `npm test`：跑测试
- `npm run screenshots`：用示例数据重新生成 README 的截图，改了界面就跑一次
- `npm run dist`：打包到 `dist/`，约两三分钟。`npm run icons` 从 `assets/icon.svg` 生成图标
- 测试程序本身时设 `TOKSTRATA_DATA_DIR` 指向数据副本，不要拿真实的 `data/` 试
- 第一次装依赖后，Electron 主程序要单独下载：`node node_modules/electron/install.js`

## 分层
- `src/core`：采集、数据库、额度。纯 Node，不许引用 electron，这样才能单独测试。
- `src/main`：窗口、托盘、IPC、通知。`core` 跑在工作线程里（`engine.js`），主进程不做重活。
- `src/renderer`：界面。只通过 `window.strata` 拿数据；没有它时自动用 `sample.js` 的示例数据。
- `src/shared`：两边共用的纯函数，时区换算和界面文字。
- 数据怎么流动、为什么这样设计，见 `docs/architecture.md`。

## 容易踩的坑
- tokscale 每查一次要扫完全部日志，少则一两秒，多则十秒，和查询的日期范围无关。不要在界面操作里调用它。
- 统计查询必须带 `--offline`。不带时 tokscale 会读取 Cursor 桌面版等程序的登录信息去联网，README 承诺过不会这样。
- tokscale 把 Codex、Antigravity 的思考 token 单独放在 `reasoning`，不含在 `output` 里，`usageRow` 会加起来。小时查询没有这个字段，所以小时合计比每天合计略少是正常的。
- 改了统计算法要给 `sync.js` 里对应的版本号加一。重算不能清空旧数据，源日志可能早就没了。升级 tokscale 也要拿真实数据副本核对：总览、明细、小时三种查询必须一个 token 都不差。
- Antigravity 的几个来源会读到同一批会话，分开查再相加会重复计算。查询时不要按来源拆开，见 `Syncer` 的 `#hours`。
- 逐轮明细（`src/core/turns/`）和 tokscale 各读各的，改完要拿真实会话核对合计。各家日志的坑写在 `docs/architecture.md`。
- 源日志会被工具自己清理（Claude Code 默认 30 天），新查到的可能比库里的少。日志里还有的存 `usage`，已经没有的存 `gone`，读用量要两张一起读。规则在 `history.js`，改之前先看 `docs/architecture.md` 的“怎么保住历史”：只看总量少了多少，不要去猜会话换到了哪，那样改过两次都会重复算。改完跑 `$env:ROUNDS=1000; node --test tests/simulation.test.js`。
- 要补哪些由 `sync.js` 直接拿库和总览比，不要改回“记住上次同步到哪”，那样中途失败、导入、价格晚到时都会漏。
- Cursor 本机没有完整用量，只有 tokscale 或 Token Monitor 同步的缓存（`cursor-cache.js` 每次刷新自动取新的）。同一目录里有登录信息，不要读。Cursor 的 Grok Build 不在那份缓存里，服务器也查不到，用量只在 `~/.grok/agent-host-daemon/daemon.log` 的 `Setting token details` 行，由 `grok-build.js` 转成 Cursor 缓存；这是调试日志，Cursor 更新后可能换格式，数字突然没了先查这里。
- 更新一次价格在慢的网络上要一分钟，不要放在读用量前面等。没有价格时存下的费用是 0，拿到价格后要补。
- 一个 Codex 会话可能续写成好几个日志文件，用 `sessionKey()` 归组，不要直接拿日志编号当会话。
- 不是 tokscale 支持的工具我们都支持。每个时区用自己的 tokscale 配置目录，要先登录或同步的（Trae、Warp、Capy、Amp 等）缓存在用户自己的配置目录里，我们读不到，只有 Cursor 会自动带过来。升级 tokscale 后用 `tokscale clients --json` 看每个工具的读取位置，再更新 README 的支持列表和 `src/shared/tools.js` 里的名字。
- 在新的 tokscale 配置目录里，第一条命令必须是 `config set timezone`。其他任何命令（包括 `config get`）都会让它固定成系统时区，之后改不了。
- 界面里的 Date 都是“墙上时间”，只能用 `getUTC*` 读，不要用 `getHours()` 这类跟着电脑时区走的方法。真实时刻先用 `Data.wall()` 换算。
- 界面文字写在 `src/shared/i18n/`，中英文两份都要加；代码里写死中文会过不了测试。
- 不要在 Git Bash 里手动测 `agy -p /usage`：它会把 `/usage` 改写成文件路径，变成真的提问。用 Node 的 `execFile` 或 PowerShell。
- 1.1.11 之前的 `agy` 会把 `/usage` 当成提问发给模型，消耗用户额度。调用前必须先查版本。
- Claude 5 小时窗口的推算规则（首条消息起算、10 分钟取整）是和官方时间对照出来的，不是公开规则，界面上必须标明“推算”。
- 不要用 `fs.cpSync`，它在 Windows 上遇到中文路径会报 EIO，用 `src/core/files.js`。
- Claude 的每行日志都带 `cwd`，会随执行的命令变化。判断聊天属于哪个文件夹用 `folderOf` 的规则，不要取最后一个。
- 会话标题、路径都来自外部日志，拼进 HTML 前必须过 `esc()`。
- 颜色分两组，不要混用。工具：四个有固定颜色，其余的里面用得最多的三个领 `--t1` 到 `--t3`，再多的算“其他”。模型和项目：`--s1` 到 `--s4`，按当前时间段的前四名分配。改颜色要重新验证色弱时相邻两色能不能分清，对比度由 `tests/looks.test.js` 检查，所以颜色要写成具体色值。
- 三种风格只改 `styles.css` 开头的变量，不改布局。窗口底色在 `src/shared/skins.js` 还有一份。改界面后三种风格、深浅两套都要看一遍。
- 战报图是单独的 SVG，读不到页面样式，颜色在 `card.js` 里换成实际的值，写进去的文字都要过 `esc()`，有一处不合法整张图就打不开。图上不能出现项目名、会话标题和提问，模型名只出现在年度总结里。年度总结固定用整年的数据，不跟界面上选的时间走；它的分层、模型横条的颜色和工具列表用同一份名单，改一处要一起改。具体日期和费用一样，默认不写在图上。小时数据没有模型和项目，筛了它们时不能用。
- 在 SVG 里，柱子和文字不接鼠标（样式里关掉了），提示和点击靠 `.hit`。
- 界面里的序号每次刷新都会变，要长期保存的状态用 `Data.key()` 的值。
- Electron 脚本里不能在顶层 `await app.whenReady()`，会和入口加载互相等死，用 `.then()`。
- 打包后外部程序要从 `app.asar.unpacked` 启动，路径用 `paths.js` 的 `unpacked()`，不要自己拼。
- 免安装版的 `unpackDirName` 必须是 `true`，否则第二次启动会删掉正在运行那份的文件。改了打包配置要实际连开两次验证。
- Electron 的 `Notification` 要留着引用，不然被回收后点击没反应。
- 窗口右上角约 138×47 像素是系统的窗口按钮，永远盖在网页上面，`npm run demo` 里看不出来。放到顶部的东西（包括抽屉）要让开它，并设 `-webkit-app-region: no-drag`，否则会点到系统按钮或变成拖动窗口。
- 窗口看不见时 `requestAnimationFrame` 不触发，界面不会重画。用脚本检查界面时先让窗口可见。

## 文档
- `README.md` 是英文，`README.zh-CN.md` 是中文，改一份就要同步改另一份。
- 工具图标在 `docs/images/tools/`，README 和界面共用，界面里的网址是 `icons/<文件名>.png`。图形 96 像素、圆角、四周留 8 像素透明边，浅色深色背景都要看得清。加图标时把来源写进 `THIRD_PARTY_NOTICES.md`，文件名和工具编号不同的话补到 `src/shared/tools.js`。
- 每个版本的变化写进 `CHANGELOG.md`，发布说明从那里取。

## 隐私
- `data/`、`*.local.*`、`*.sqlite` 里是真实用量，已被忽略，不要提交，也不要贴进 issue 或文档。
- 截图和文档示例一律用 `npm run demo` 的示例数据。
- Claude 登录令牌只在 `src/core/quota/claude.js` 里读取，只发给 api.anthropic.com，不写日志、不落库、不传给界面。
