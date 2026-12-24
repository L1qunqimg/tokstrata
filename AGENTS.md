# TokStrata 项目说明（给各个 agent 看）

本机 AI 编程工具的 token 用量大面板。Electron 窗口加原生 ES 模块，没有构建步骤，不用框架。

## 命令（PowerShell）
- `npm start`：打开程序
- `npm run demo`：用示例数据在浏览器里看界面，地址 http://127.0.0.1:4173
- `npm run sync`：不开窗口，同步一次并打印总数，用来核对数据；后面加 `-- Asia/Shanghai` 可以指定时区
- `npm test`：跑测试
- 第一次装依赖后，Electron 主程序要单独下载：`node node_modules/electron/install.js`

## 分层
- `src/core`：采集、数据库、额度。纯 Node，不许引用 electron，这样才能单独测试。
- `src/main`：窗口、IPC、通知。`core` 跑在工作线程里（`engine.js`），主进程不做重活。
- `src/renderer`：界面。只通过 `window.strata` 拿数据；没有它时自动用 `sample.js` 的示例数据。
- `src/shared`：两边共用的纯函数，时区换算和界面文字。
- 数据怎么流动、为什么这样设计，见 `docs/architecture.md`。

## 容易踩的坑
- tokscale 每查一次要扫完全部日志，约 4 秒，和查询的日期范围无关。不要在界面操作里调用它。
- Antigravity 的几个来源会读到同一批会话，分开查再相加会重复计算。查询时不要按来源拆开，见 `Syncer` 的 `#hours`。
- 源日志会被工具自己清理（Claude Code 默认 30 天）。`Store.replaceDay` 发现数据明显变少时会拒绝覆盖，别去掉这个判断。
- 在新的 tokscale 配置目录里，第一条命令必须是 `config set timezone`。其他任何命令（包括 `config get`）都会让它固定成系统时区，之后改不了。
- 界面里的 Date 都是“墙上时间”，只能用 `getUTC*` 读，不要用 `getHours()` 这类跟着电脑时区走的方法。真实时刻先用 `Data.wall()` 换算。
- 界面文字写在 `src/shared/i18n/`，中英文两份都要加；代码里写死中文会过不了测试。
- 不要在 Git Bash 里手动测 `agy -p /usage`：它会把 `/usage` 改写成文件路径，变成真的提问。用 Node 的 `execFile` 或 PowerShell。
- 1.1.11 之前的 `agy` 会把 `/usage` 当成提问发给模型，消耗用户额度。调用前必须先查版本。
- Claude 5 小时窗口的推算规则（首条消息起算、10 分钟取整）是和官方时间对照出来的，不是公开规则，界面上必须标明“推算”。
- 不要用 `fs.cpSync`，它在 Windows 上遇到中文路径会报 EIO，用 `src/core/files.js`。
- Claude 的每行日志都带 `cwd`，会随执行的命令变化。判断聊天属于哪个文件夹用 `folderOf` 的规则，不要取最后一个。
- 会话标题、路径都来自外部日志，拼进 HTML 前必须过 `esc()`。
- 工具的颜色是固定的；模型和项目用另一组颜色，按当前时间段的前四名分配。两组不要混用。
- 界面里的序号每次刷新都会变，要长期保存的状态用 `Data.key()` 的值。

## 隐私
- `data/`、`*.local.*`、`*.sqlite` 里是真实用量，已被忽略，不要提交，也不要贴进 issue 或文档。
- 截图和文档示例一律用 `npm run demo` 的示例数据。
- Claude 登录令牌只在 `src/core/quota/claude.js` 里读取，只发给 api.anthropic.com，不写日志、不落库、不传给界面。
