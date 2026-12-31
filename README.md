<div align="center">

<img src="assets/icon.png" width="128" alt="TokStrata">

<h1>TokStrata</h1>

<p><strong>See where your AI coding tokens went, layer by layer.</strong></p>

<p>Claude Code, Codex, Antigravity and 50 other AI coding tools, on one timeline.<br>Your usage data never leaves your computer.</p>

<p>
<a href="https://github.com/L1qunqimg/tokstrata/releases/latest"><img src="https://img.shields.io/github/v/release/L1qunqimg/tokstrata?style=flat-square&label=Release&labelColor=20282d&color=9a83ea" alt="Release"></a>
<a href="#install"><img src="https://img.shields.io/badge/Windows%2011-x64-4a90e8?style=flat-square&labelColor=20282d" alt="Windows 11: x64"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-17a592?style=flat-square&labelColor=20282d" alt="License: MIT"></a>
<a href="#privacy"><img src="https://img.shields.io/badge/Telemetry-none-e0713c?style=flat-square&labelColor=20282d" alt="Telemetry: none"></a>
</p>

<p>
<a href="https://github.com/L1qunqimg/tokstrata/releases">Download</a> ·
<a href="#what-it-answers">Features</a> ·
<a href="#supported-tools">Supported tools</a> ·
<a href="#privacy">Privacy</a> ·
<a href="#how-it-works">How it works</a>
</p>

<p>English | <a href="README.zh-CN.md">简体中文</a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/en/overview-dark.png">
  <img src="docs/images/en/overview-light.png" alt="TokStrata window: a timeline on top, limits for three tools below it, then a stacked usage chart and rankings by tool, model, project and session">
</picture>

<sub>Screenshots on this page use sample data.</sub>

</div>

Your coding tools already keep usage logs on your computer. TokStrata reads them and puts months of history in one window: what you used, what it would cost at API prices, and how much of each limit is left.

## What it answers

| Question | Where to look |
|---|---|
| What used the most this month, and for which project? | Drag across the timeline, then select a tool, model or project. The whole window follows. |
| Which prompt was the expensive one? | Open a session. It shows tokens for every turn, with the prompt and the tools it called. |
| Will I run out before my limit resets? | The strip under the timeline shows what is left. If you are using it too fast, it shows when you will run out. |
| Is my subscription worth the money? | Enter your monthly fees in Settings to compare them with API prices. |
| Which tool is taking over? | Strata smooths out daily jumps, so you can see each layer grow or shrink. |
| When do I use these tools most? | Rhythm shows the hours of the week. Calendar shows each day, your streak and your peak. |
| Something to show a friend? | Share card makes an image you can save or copy, for the range you selected or as a year in review. It never includes project names or session titles, and cost is off by default. |

<table>
<tr>
<td rowspan="2" width="42%"><img src="docs/images/en/turns.png" alt="Session details: token breakdown, subagents, and a bar chart of tokens per turn"><br><sub>Session details, turn by turn. Usage by subagents is counted with the session that started them.</sub></td>
<td><img src="docs/images/en/calendar.png" alt="Calendar heatmap filtered to one tool"><br><sub>Calendar, filtered to one tool</sub></td>
</tr>
<tr>
<td><img src="docs/images/en/rhythm.png" alt="Heatmap of usage by weekday and hour"><br><sub>Rhythm over the last 30 days</sub></td>
</tr>
</table>

It also exports CSV, keeps your history after a tool deletes its old logs, counts days in any time zone, and comes in English and Chinese.

TokStrata is a full window for looking back over months of usage. If you want a small always-visible widget or sync between computers, try [Token Monitor](https://github.com/Javis603/token-monitor).

### Styles

Settings has three styles, each with a light and a dark version. **Slate** is the default. **Core** has a stone background and adds textures to the four main colors in the chart, so neighboring blocks are easier to tell apart. **Ink** is pure white or near black, with the strongest contrast.

<table>
<tr>
<td colspan="2"><img src="docs/images/en/strata.png" alt="Strata chart: usage by tool over several months, stacked in layers"><br><sub>Strata</sub></td>
<td rowspan="2" width="30%"><img src="docs/images/en/card.png" alt="Share card: total usage, strata, share by tool and a few numbers"><br><sub>Share card</sub></td>
</tr>
<tr>
<td><img src="docs/images/en/style-core.png" alt="Main window in the Core style"><br><sub>Core, light</sub></td>
<td><img src="docs/images/en/style-ink.png" alt="Main window in the Ink style"><br><sub>Ink, dark</sub></td>
</tr>
</table>

## Install

Download it from [Releases](https://github.com/L1qunqimg/tokstrata/releases):

- `TokStrata-<version>-setup.exe` installs the app. Choose this one if you are not sure.
- `TokStrata-<version>-portable.exe` runs without installing. It unpacks itself every time, so it opens more slowly.

The files are not code-signed, so Windows may show a warning the first time. Select **More info**, then **Run anyway**. TokStrata has only been tested on Windows 11 (x64).

The first launch scans your whole history. Totals usually appear within a minute, and session details fill in over the next few minutes. After that it only reads what is new.

**Moving from the source version, or from another computer?** Go to Settings > Import older data and choose the old `data` folder. For every day, TokStrata compares each tool and keeps the fuller copy, so importing twice never double counts. This is for moving to a new place. If two computers were both used on the same day, their usage is not added up.

### Run from source

You need Node.js 22.15 or later. On Windows you can double-click `TokStrata.cmd`, or run:

```powershell
npm install
node node_modules/electron/install.js
npm start
```

## Supported tools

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

<p align="center"><sub>Also Gajae-Code, Kimchi and BB. Hover over an icon to see its name. Names and logos belong to their owners.</sub></p>

If one of these tools keeps its logs on this computer, TokStrata finds them and shows usage and cost without any setup. The reading is done by [tokscale](https://github.com/junhoyeo/tokscale). The first nine have been checked with real logs. The rest go through the same path but have not been checked one by one.

Four tools show more than usage and cost:

| Tool | Session titles | Turn by turn | Limits |
|---|---|---|---|
| Claude Code | Yes | Yes | Estimated 5-hour reset time. Exact figures need a CLI sign-in |
| Codex | Yes | Yes | 5-hour and weekly |
| Antigravity | Yes | Sessions since about September 2026 | 5-hour and weekly |
| WorkBuddy | Yes | No | No |

**Not included:** Amp, Trae, Warp, Capy, MiniMax Code, Devin Cloud, Factory Cloud and Hindsight. tokscale can only count them after you sign in or sync with it first, and TokStrata does not do that.

Cursor keeps usage on its own servers, and TokStrata does not sign in to it. If tokscale or Token Monitor on this computer syncs Cursor, TokStrata picks up their cached usage on every refresh, so Cursor numbers are only as recent as their last sync. It reads the usage cache only, never the saved login. Grok Build in Cursor is not part of those records, so TokStrata reads it from Grok Build's own log on this computer and counts it as Cursor. That log does not say which session a request belongs to. For a cache from another computer, use Settings > Import older data and choose the tokscale config folder.

### Where limits come from

- **Claude Code**: the 5-hour reset time is estimated from sessions on this computer, so using Claude on your phone, the web or another computer makes it less accurate. To see exact percentages, [install the Claude Code CLI](https://code.claude.com/docs/en/setup), run `claude auth login`, and turn on "Check Claude limits automatically" in Settings. It is checked about every 5 minutes. Signing in to the desktop app alone is not enough.
- **Codex**: the last record Codex wrote to its local logs.
- **Antigravity**: the signed-in `agy` CLI, version 1.1.11 or later, checked every 30 minutes.

TokStrata can notify you at 80% and 95%. To keep getting alerts after you close the window, turn on "Keep running after closing". It then stays in the system tray and only checks limits.

## How usage is counted

- **Cost** is what the same tokens would cost at API prices. It is a reference, not your bill.
- **Output** includes thinking tokens for every tool.
- **Subagents** count toward the session that started them.
- **Models**: Gemini effort suffixes such as `-high` or `-n` are combined into one model. Add your own rules in Settings, for example `gpt-5.6-* = gpt-5.6`.
- **Projects**: different spellings of the same folder, such as `E:\Blog` and `file:///e%3A/Blog`, become one project.
- **Plan fees** are spread by day, so a full month equals the monthly fee.
- **Time zone** decides which day usage belongs to. Switching to a new one recounts everything in a few minutes, and switching back is instant.
- Hourly charts can be slightly lower than daily totals, because hourly data has no thinking tokens for Codex and Antigravity.

## Keyboard

| Key | Action |
|---|---|
| <kbd>←</kbd> <kbd>→</kbd> | Previous or next period. Whole months move by month |
| <kbd>/</kbd> | Search sessions |
| <kbd>Esc</kbd> | Clear filters |
| <kbd>F5</kbd> | Refresh |

On the timeline, drag empty space to select a range, drag inside the frame to move it, drag a handle to adjust one end, and double-click to see everything.

## Privacy

Usage and session titles are stored in SQLite files on your computer and are never uploaded. Some tools use the start of your first prompt as the title, so a title can contain part of a prompt. Opening a session reads its log to show each turn; those prompts are only shown on screen and never saved.

TokStrata goes online in three cases only:

- Once a day, to download public model prices.
- When the `agy` CLI is installed, it checks Antigravity limits itself. TokStrata never touches its sign-in, and you can turn this off.
- If you turn on "Check Claude limits automatically", TokStrata reads the sign-in token saved by the Claude Code CLI and sends it only to Anthropic. This is off by default.

## How it works

```mermaid
flowchart LR
  logs[("Tool logs<br>on your computer")] --> tokscale["tokscale<br>(offline)"]
  tokscale -- "first, daily totals" --> sync["Sync"]
  tokscale -- "then sessions, day by day" --> sync
  titles[("Session titles<br>and folders")] --> sync
  sync --> db[("SQLite<br>one per time zone")]
  db --> window["TokStrata window"]
  logs -- "only the session you open" --> turns["Turn reader"] --> window
  limits["Limits: Codex logs, agy CLI,<br>Anthropic if turned on"] --> window
  limits --> tray["Tray and alerts"]
```

See [docs/architecture.md](docs/architecture.md) for the design (in Chinese), and [AGENTS.md](AGENTS.md) for working on the code.

```powershell
npm run demo         # open the interface with sample data in a browser
npm test             # run the tests
npm run screenshots  # regenerate the images on this page
npm run dist         # build the installer and the portable version
```

## License

[MIT](LICENSE). Usage is collected by [tokscale](https://github.com/junhoyeo/tokscale), and some parts were informed by [Token Monitor](https://github.com/Javis603/token-monitor). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
