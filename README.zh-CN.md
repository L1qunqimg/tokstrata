<div align="center">

<img src="assets/icon.png" width="128" alt="TokStrata">

<h1>TokStrata</h1>

<p><strong>AI 编程用掉的 token，一层一层看清楚。</strong></p>

<p>Claude Code、Codex、Antigravity 等 53 种 AI 编程工具的用量，都在同一条时间轴上。<br>用量数据不会离开你的电脑。</p>

<p>
<a href="https://github.com/L1qunqimg/tokstrata/releases/latest"><img src="https://img.shields.io/github/v/release/L1qunqimg/tokstrata?style=flat-square&label=%E7%89%88%E6%9C%AC&labelColor=20282d&color=9a83ea" alt="版本"></a>
<a href="#安装"><img src="https://img.shields.io/badge/Windows%2011-x64-4a90e8?style=flat-square&labelColor=20282d" alt="Windows 11: x64"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/%E5%8D%8F%E8%AE%AE-MIT-17a592?style=flat-square&labelColor=20282d" alt="协议: MIT"></a>
<a href="#隐私"><img src="https://img.shields.io/badge/%E9%81%A5%E6%B5%8B-%E6%97%A0-e0713c?style=flat-square&labelColor=20282d" alt="遥测: 无"></a>
</p>

<p>
<a href="https://github.com/L1qunqimg/tokstrata/releases">下载</a> ·
<a href="#能回答什么问题">功能</a> ·
<a href="#支持的工具">支持的工具</a> ·
<a href="#隐私">隐私</a> ·
<a href="#工作原理">工作原理</a>
</p>

<p><a href="README.md">English</a> | 简体中文</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/zh-CN/overview-dark.png">
  <img src="docs/images/zh-CN/overview-light.png" alt="TokStrata 主窗口：上面是时间轴，下面依次是三个工具的额度、堆叠用量图，以及工具、模型、项目和会话的排行">
</picture>

<sub>本页截图都是示例数据。</sub>

</div>

这些工具本来就会在你的电脑上记用量日志。TokStrata 把日志读出来，几个月的历史放进一个窗口：用了多少，按 API 价要花多少钱，额度还剩多少。

## 能回答什么问题

| 想知道 | 在哪看 |
|---|---|
| 这个月什么用得最多，花在哪个项目上？ | 在时间轴上拖出一段，再点工具、模型或项目，整个窗口都会跟着变 |
| 哪一次提问最费？ | 点开会话，能看到每一轮用了多少、问了什么、调用了哪些工具 |
| 额度能不能撑到刷新？ | 时间轴下面一条就是剩余额度。用得太快时，会显示大约几点用完 |
| 订阅值不值？ | 在设置里填上月费，和 API 价比一比 |
| 哪个工具越用越多？ | “地层”把每天的跳动抹平，看各层的厚薄怎么变 |
| 平时都在什么时候用？ | “作息”按一周的时段看，“日历”按天看，还有连续天数和最高的一天 |
| 想发给朋友看？ | 点“战报”生成一张图，可以是现在选的这段时间，也可以是年度总结，保存或复制都行。图上没有项目名和会话标题，费用默认不显示 |

<table>
<tr>
<td rowspan="2" width="42%"><img src="docs/images/zh-CN/turns.png" alt="会话详情：token 构成、子代理，以及每一轮用量的柱状图"><br><sub>会话详情，一轮一轮看。子代理的用量算在派出它的会话里</sub></td>
<td><img src="docs/images/zh-CN/calendar.png" alt="只看一个工具的日历热力图"><br><sub>日历，只看一个工具</sub></td>
</tr>
<tr>
<td><img src="docs/images/zh-CN/rhythm.png" alt="按星期和小时统计的用量热力图"><br><sub>最近 30 天的作息</sub></td>
</tr>
</table>

另外还能导出 CSV。工具清理掉旧日志后，统计过的历史还在。可以按任意时区划分日期，界面有中文和英文。

TokStrata 是一个用来回看几个月用量的大窗口。想要一直显示的小挂件，或者多台电脑同步，可以用 [Token Monitor](https://github.com/Javis603/token-monitor)。

### 换个样子

设置里有三种风格，每种都有浅色和深色：**岩板**是默认的；**岩芯**用石色的底，图上主要的四种颜色带纹理，相邻的色块更容易分开；**墨**是纯白或近黑的底，对比最强。

<table>
<tr>
<td colspan="2"><img src="docs/images/zh-CN/strata.png" alt="地层图：几个月里各个工具的用量叠成一层一层"><br><sub>地层图</sub></td>
<td rowspan="2" width="30%"><img src="docs/images/zh-CN/card.png" alt="战报：总用量、地层图、各工具占比和几个数字"><br><sub>战报</sub></td>
</tr>
<tr>
<td><img src="docs/images/zh-CN/style-core.png" alt="岩芯风格的主窗口"><br><sub>岩芯，浅色</sub></td>
<td><img src="docs/images/zh-CN/style-ink.png" alt="墨风格的主窗口"><br><sub>墨，深色</sub></td>
</tr>
</table>

## 安装

在 [Releases](https://github.com/L1qunqimg/tokstrata/releases) 下载：

- `TokStrata-<版本>-setup.exe` 是安装版，不确定选哪个就选它。
- `TokStrata-<版本>-portable.exe` 不用安装，双击就能用。每次打开都要先解压，所以启动慢一些。

程序没有代码签名，第一次打开时 Windows 可能会拦一下，点“更多信息”，再点“仍要运行”。目前只在 Windows 11（x64）上测试过。

第一次打开要扫完全部历史，一般一分钟内出现总览，会话明细再花几分钟在后台补齐。之后只读新增的部分。

**以前用源码运行过，或者换了电脑？** 打开“设置”里的“导入旧数据”，选以前的 `data` 文件夹。程序会按天、按工具比较，哪边更全就留哪边，重复导入不会多算。这个功能是搬家用的，两台电脑同一天都用过的话，不会相加。

### 从源码运行

需要 Node.js 22.15 或更新版本。Windows 上可以直接双击 `TokStrata.cmd`，也可以用命令：

```powershell
npm install
node node_modules/electron/install.js
npm start
```

## 支持的工具

<p align="center">
  <img src="docs/images/tools/claude.png" width="44" alt="Claude Code" title="Claude Code">
  <img src="docs/images/tools/codex.png" width="44" alt="Codex" title="Codex">
  <img src="docs/images/tools/antigravity.png" width="44" alt="Antigravity" title="Antigravity">
  <img src="docs/images/tools/workbuddy.png" width="44" alt="WorkBuddy" title="WorkBuddy">
  <img src="docs/images/tools/cursor.png" width="44" alt="Cursor" title="Cursor">
  <img src="docs/images/tools/grok-build.png" width="44" alt="Grok Build" title="Grok Build">
  <img src="docs/images/tools/deepseek-harness.png" width="44" alt="DeepSeek Harness" title="DeepSeek Harness">
  <img src="docs/images/tools/opencode.png" width="44" alt="OpenCode" title="OpenCode">
  <img src="docs/images/tools/kiro.png" width="44" alt="Kiro" title="Kiro">
  <img src="docs/images/tools/gemini-cli.png" width="44" alt="Gemini CLI" title="Gemini CLI">
  <img src="docs/images/tools/copilot.png" width="44" alt="GitHub Copilot CLI" title="GitHub Copilot CLI">
  <img src="docs/images/tools/qwen.png" width="44" alt="Qwen Code" title="Qwen Code">
  <img src="docs/images/tools/kimi.png" width="44" alt="Kimi" title="Kimi">
  <img src="docs/images/tools/cline.png" width="44" alt="Cline" title="Cline">
  <img src="docs/images/tools/roocode.png" width="44" alt="Roo Code" title="Roo Code">
  <img src="docs/images/tools/kilo.png" width="44" alt="Kilo" title="Kilo">
  <img src="docs/images/tools/zed.png" width="44" alt="Zed" title="Zed">
  <img src="docs/images/tools/droid.png" width="44" alt="Factory Droid" title="Factory Droid">
  <img src="docs/images/tools/devin.png" width="44" alt="Devin" title="Devin">
  <img src="docs/images/tools/junie.png" width="44" alt="Junie" title="Junie">
  <img src="docs/images/tools/openclaw.png" width="44" alt="OpenClaw" title="OpenClaw">
  <img src="docs/images/tools/hermes.png" width="44" alt="Hermes Agent" title="Hermes Agent">
  <img src="docs/images/tools/goose.png" width="44" alt="Goose" title="Goose">
  <img src="docs/images/tools/crush.png" width="44" alt="Crush" title="Crush">
  <img src="docs/images/tools/augment.png" width="44" alt="Augment Code" title="Augment Code">
  <img src="docs/images/tools/mistral-vibe.png" width="44" alt="Mistral Vibe" title="Mistral Vibe">
  <img src="docs/images/tools/mimo.png" width="44" alt="MiMo Code" title="MiMo Code">
  <img src="docs/images/tools/zcode.png" width="44" alt="ZCode" title="ZCode">
  <img src="docs/images/tools/qoder.png" width="44" alt="Qoder" title="Qoder">
  <img src="docs/images/tools/codebuddy.png" width="44" alt="CodeBuddy" title="CodeBuddy">
  <img src="docs/images/tools/cherry-studio.png" width="44" alt="Cherry Studio" title="Cherry Studio">
  <img src="docs/images/tools/lm-studio.png" width="44" alt="LM Studio" title="LM Studio">
  <img src="docs/images/tools/unsloth.png" width="44" alt="Unsloth Studio" title="Unsloth Studio">
  <img src="docs/images/tools/muse.png" width="44" alt="Muse Code" title="Muse Code">
  <img src="docs/images/tools/command-code.png" width="44" alt="Command Code" title="Command Code">
  <img src="docs/images/tools/opencodereview.png" width="44" alt="OpenCodeReview" title="OpenCodeReview">
  <img src="docs/images/tools/pi.png" width="44" alt="Pi" title="Pi">
  <img src="docs/images/tools/omp.png" width="44" alt="Oh My Pi" title="Oh My Pi">
  <img src="docs/images/tools/senpi.png" width="44" alt="Senpi" title="Senpi">
  <img src="docs/images/tools/prime-agent.png" width="44" alt="Prime Agent" title="Prime Agent">
  <img src="docs/images/tools/codebuff.png" width="44" alt="Codebuff" title="Codebuff">
  <img src="docs/images/tools/freebuff.png" width="44" alt="Freebuff" title="Freebuff">
  <img src="docs/images/tools/mux.png" width="44" alt="Mux" title="Mux">
  <img src="docs/images/tools/jcode.png" width="44" alt="Jcode" title="Jcode">
  <img src="docs/images/tools/fx.png" width="44" alt="fx" title="fx">
  <img src="docs/images/tools/reasonix.png" width="44" alt="Reasonix" title="Reasonix">
  <img src="docs/images/tools/proma.png" width="44" alt="Proma" title="Proma">
  <img src="docs/images/tools/raven.png" width="44" alt="Raven" title="Raven">
  <img src="docs/images/tools/aside.png" width="44" alt="Aside" title="Aside">
  <img src="docs/images/tools/empryo.png" width="44" alt="Empryo" title="Empryo">
</p>

<p align="center"><sub>另外还有 Gajae-Code、Kimchi 和 BB。鼠标停在图标上可以看名字。名称和图标归各自的所有者。</sub></p>

这些工具只要把日志存在本机，TokStrata 就能自己找到，显示用量和费用，不用设置。日志由 [tokscale](https://github.com/junhoyeo/tokscale) 读取。前九个用真实日志核对过，其余的走同一套流程，但没有逐个核对。

其中四个还能看到更多：

| 工具 | 会话标题 | 逐轮明细 | 额度 |
|---|---|---|---|
| Claude Code | 有 | 有 | 5 小时刷新时间是推算的，准确的百分比需要登录命令行 |
| Codex | 有 | 有 | 5 小时和每周 |
| Antigravity | 有 | 大约 2026 年 9 月以后的会话有 | 5 小时和每周 |
| WorkBuddy | 有 | 没有 | 没有 |

**暂不支持**：Amp、Trae、Warp、Capy、MiniMax Code、Devin Cloud、Factory Cloud 和 Hindsight。它们要先用 tokscale 登录或同步才有数据，TokStrata 不会去做这一步。

Cursor 的用量存在它自己的服务器上，TokStrata 不会去登录。本机的 tokscale 或 Token Monitor 同步过 Cursor 的话，每次刷新都会自动读它们的用量缓存，所以 Cursor 的数字只到它们最后一次同步为止。只读用量缓存，不碰登录信息。Cursor 里的 Grok Build 不在这些记录里，TokStrata 直接读它在本机的运行日志，算在 Cursor 名下；日志没写每次请求属于哪个会话，所以只能看总量。别的电脑上的缓存，可以在“设置”的“导入旧数据”里选 tokscale 的配置文件夹。

### 额度从哪来

- **Claude Code**：5 小时的刷新时间按本机的对话推算，在手机、网页或别的电脑上用过会有偏差。想看准确的百分比，需要[安装 Claude Code 命令行](https://code.claude.com/docs/en/setup)，运行 `claude auth login`，再到设置里打开“自动查询 Claude 额度”，大约每 5 分钟查一次。只登录桌面版是读不到的。
- **Codex**：Codex 写在本机日志里的最后一次记录。
- **Antigravity**：已登录的 `agy` 命令行，需要 1.1.11 或更新版本，每 30 分钟查一次。

用到 80% 和 95% 时会各通知一次。想在关掉窗口后也收到提醒，就打开“关闭窗口后继续运行”，程序会收进系统托盘，只查额度，不扫日志。

## 用量怎么算

- **费用**是同样的 token 按 API 价格要花多少，只是参考，不是账单。
- **输出**包含思考 token，各个工具都一样。
- **子代理**的用量算在派出它的会话里。
- **模型**：Gemini 的 `-high`、`-n` 这类档位后缀会合并成同一个模型。也可以在设置里自己加规则，比如 `gpt-5.6-* = gpt-5.6`。
- **项目**：同一个文件夹的不同写法会合成一个，比如 `E:\Blog` 和 `file:///e%3A/Blog`。
- **订阅费**按天摊，整月正好等于月费。
- **时区**决定用量算在哪一天。换到没用过的时区要重新统计几分钟，换回来马上就能看。
- 按小时的图可能比每天的合计略少，因为 Codex 和 Antigravity 的小时数据里没有思考 token。

## 快捷键

| 按键 | 作用 |
|---|---|
| <kbd>←</kbd> <kbd>→</kbd> | 往前或往后翻一段，选了整月时按月翻 |
| <kbd>/</kbd> | 搜索会话 |
| <kbd>Esc</kbd> | 清掉筛选 |
| <kbd>F5</kbd> | 刷新 |

在时间轴上，空白处拖动是新选一段，框里拖动是平移，拖两端的手柄调整起止日期，双击看全部。

## 隐私

用量和会话标题存在本机的 SQLite 文件里，不上传。有些工具拿第一句提问的开头当标题，所以标题里可能有提问的内容。点开会话时会现读它的日志来显示每一轮，这里的提问只显示在屏幕上，不会另外保存。

只有三种情况会联网：

- 每天下载一次公开的模型价格。
- 装了 `agy` 命令行时，由它自己联网查 Antigravity 额度，本程序不接触它的登录信息。可以在设置里关掉。
- 你在设置里打开“自动查询 Claude 额度”后，会读取 Claude Code 命令行保存在本机的登录令牌，只发给 Anthropic。默认关闭。

## 工作原理

```mermaid
flowchart LR
  logs[("各工具在本机的<br>用量日志")] --> tokscale["tokscale<br>（离线）"]
  tokscale -- "先查每天的总量" --> sync["同步"]
  tokscale -- "再逐天补会话明细" --> sync
  titles[("会话标题<br>和所在文件夹")] --> sync
  sync --> db[("SQLite<br>每个时区一份")]
  db --> window["TokStrata 窗口"]
  logs -- "只读你点开的会话" --> turns["逐轮明细"] --> window
  limits["额度：Codex 日志、agy 命令行、<br>打开后才查的 Anthropic"] --> window
  limits --> tray["托盘和提醒"]
```

设计思路见 [docs/architecture.md](docs/architecture.md)，改代码前请先看 [AGENTS.md](AGENTS.md)。

```powershell
npm run demo         # 用示例数据在浏览器里看界面
npm test             # 跑测试
npm run screenshots  # 重新生成本页的截图
npm run dist         # 打包安装版和免安装版
```

## 协议

[MIT](LICENSE)。用量采集依赖 [tokscale](https://github.com/junhoyeo/tokscale)，部分实现参考了 [Token Monitor](https://github.com/Javis603/token-monitor)，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
