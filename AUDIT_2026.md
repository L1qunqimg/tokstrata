# TokStrata 2026 深度体检报告

本报告记录对 `feat/2026-annual-wrap-and-audit` 分支（基于 `main` 的 `cf6c882`）的全代码库审计结果、已修复问题、暂缓建议及验证证据。全文仅使用测试夹具与示例数据（`npm run demo`），不包含任何真实用量或隐私信息。

## 审计范围与方法

- 覆盖目录：`src/core/`、`src/core/sources/`、`src/core/turns/`、`src/core/quota/`、`src/main/`、`src/renderer/`、`src/renderer/charts/`、`src/renderer/panels/`、`src/shared/`、`scripts/`。
- 重点核查方向：
  1. 历史保留、去重与恢复（`history.js` / `store.js` / `sync.js`）；
  2. SQLite WAL 并发读写、锁等待、坏数据容错与原子备份；
  3. Windows 中文路径、文件名合法性、CSV 公式注入与 HTML/SVG `esc()` 转义；
  4. 墙上时间（`Data.wall()` / `getUTC*`）、跨年、闰年与夏令时边界；
  5. 逐轮明细解析（`src/core/turns/`）与三种风格 × 深浅主题 × 中英文渲染细节。
- 修复遵循“先复现失败测试，再最小修复并回归验证”的原则，全部新增回归测试位于 [audit.test.js](tests/audit.test.js)。

## 已修复问题

### 高严重度

1. **无会话编号（`NO_SESSION = '?'`）的当天用量在部分消失后恢复时被重复计算**
   - 位置：`src/core/history.js`（`stillGone`，约第 97–102 行）。
   - 根因：没有会话编号的明细在入库时会被记为 `'?'`，但 `stillGone` 只把 `!session` 视为匿名记录，导致当天同一小时内 `'?'` 缺失后恢复时被当作普通新会话，与 `gone` 里的旧记录叠加。实测复现为 `100` 变成 `160`。
   - 修复：将 `!session || session === NO_SESSION` 统一判定为匿名记录，并在排序时优先匹配 `again.has`，其次匿名记录，最后其他记录。
   - 验证：`tests/audit.test.js` 中“当天同一小时里少掉一部分又恢复，不会重复计算”“当天恢复旧用量同时又有新用量，合计准确”修复前失败（`160`、`210`），修复后通过（`100`、`150`）；1000 轮随机模拟 0 失败。

2. **SQLite WAL 写事务使用 `BEGIN`（DEFERRED），并发升级写时绕过 `busy_timeout` 直接报 `database is locked`**
   - 位置：`src/core/store.js`（`transaction`，约第 63–66 行）。
   - 根因：在 WAL 模式下，先以 `BEGIN` 开启延迟读事务再执行写操作时，若其他连接正在写入，SQLite 会立即返回 `SQLITE_BUSY` 而不等待 `busy_timeout`；同时 `catch` 内直接 `ROLLBACK` 在无活跃事务时可能覆盖原始错误。
   - 修复：改为 `BEGIN IMMEDIATE`，使并发写按 `PRAGMA busy_timeout = 5000` 正常等待；`ROLLBACK` 包在 `try/catch` 中避免遮蔽原错误。
   - 验证：`tests/audit.test.js` 两条并发锁测试修复前 1ms 内报错失败，修复后均等待约 490–533ms 后抛出锁错误，且解锁后可立即继续写入。

3. **`Store.absorb` 导入更高 `usageVersion` 的库时会把本地旧版本号提前改成新版本**
   - 位置：`src/core/store.js`（`absorb`，约第 211–244 行）。
   - 根因：只要 `version !== ownVersion` 就直接覆盖本地 `usageVersion`，当本地为 `v1` 而导入源为 `v2` 时，会导致本地其余 `v1` 日子跳过重算。
   - 修复：仅在 `Number(version) < Number(ownVersion)` 时把本地版本号回退，触发后续同步重算。
   - 验证：`tests/audit.test.js` 修复前得到 `'2'`，修复后保持 `'1'`。

4. **`openZone.refresh` 并发调用会重复执行 `pinZone`**
   - 位置：`src/core/open.js`（约第 18–40 行）。
   - 根因：`prepared` 标志在 `await tokscale.pinZone(zone)` 完成之后才置位，首次启动若同时触发两次 `refresh()`，会并发调用两次 `pinZone`。
   - 修复：增加 `pending` Promise 复用，串行化首次初始化与刷新流程。
   - 验证：`tests/audit.test.js` 并发测试修复前调用 2 次，修复后仅 1 次。

### 中严重度

5. **`Store.absorb` 合并 `sessions` 时跳过已有标题的记录，导致缺失的 `project` / `parent` 无法补全**
   - 位置：`src/core/store.js`（`#fillSessions` / `absorb`，约第 178–244 行）。
   - 根因：按 `title <> ''` 过滤了整条会话记录，使得本地有标题但缺项目路径或主会话编号的记录永远得不到补全。
   - 修复：新增 `#fillSessions` 使用 `ON CONFLICT DO UPDATE`，逐列只补空值，不覆盖本地已有非空字段。
   - 验证：`tests/audit.test.js` 双向补全测试通过。

6. **`GrokBuild.update` 遇到其他 Cursor 缓存里的非法时间戳或非数组 `usageEventsDisplay` 会抛出 `Invalid time value`**
   - 位置：`src/core/grok-build.js`（`readEvents` / `dayOf` / `update`）。
   - 根因：`readEvents` 未校验数组类型，`dayOf` 对非法时间直接调用 `new Date(...).toISOString()`。
   - 修复：校验 `Array.isArray`；`dayOf` 对非有限时间戳返回 `null` 并过滤；补充 `size === this.offset` 早退及 `writeFileSync(..., 'utf8')`。
   - 验证：`tests/audit.test.js` 坏缓存用例修复前抛出 `Invalid time value`，修复后正常写出有效事件。

7. **Claude 会话标题读取在末尾遇到空标题或损坏行时直接放弃**
   - 位置：`src/core/sources/claude.js`（`readTranscript`，约第 49–58 行）。
   - 根因：仅检查最后一次出现的 `"type":"<type>"` 位置，末尾若有截断行或空标题就会返回空字符串。
   - 修复：改为倒序循环查找，并校验 `row?.type === type`，直到找到非空有效标题。
   - 验证：`tests/audit.test.js` 用例修复前返回 `''`，修复后返回 `'真实标题'`。

8. **逐轮明细解析对异常时间戳、损坏子代理和缺省字段不够稳健**
   - 位置：`src/core/turns/timeline.js`、`src/core/turns/claude.js`、`src/core/turns/codex.js`。
   - 问题与修复：
     - `Timeline` 对非有限时间戳归一化为 `null`，避免 `at`/`end` 被污染成 `NaN`。
     - `claudeTurns` 逐个捕获子代理异常；对 `message.content` 做 `Array.isArray` 校验；缺失 `message.id` 和 `uuid` 时使用 `Symbol()` 避免不同回复撞键合并。
     - `codexTurns` 仅索引 `.jsonl` / `.jsonl.zst` 文件；支持字符串或数组 `payload.content`；`input_tokens` / `output_tokens` 缺失时默认 `0`；对 `[id, ...related]` 去重并跳过缺失文件。
   - 验证：`tests/audit.test.js` 三组逐轮明细容错测试修复前全部失败，修复后全部通过。

9. **同步数值、外部 SQLite 只读锁等待与原子写加固**
   - 位置：`src/core/sync.js`、`src/core/store.js`、`src/core/settings.js`、`src/core/quota/polled.js`、`src/core/sources/{codex,antigravity,workbuddy}.js`、`src/core/quota/{codex,claude-window}.js`。
   - 修复：
     - `sync.js`：`usageRow` 对非有限/负数归零；`#run` 判定 `stored.get(key)` 判空；`#overview` 校验 `syncedFrom`/`syncedAt` 为正有限数；`#queryHours` 过滤越界小时。
     - `store.js`：`backup` 经同目录 `.tmp` 临时文件 + `renameSync` 原子落盘并清理失败残留；`vanish` 跳过空列表和不存在的记录；`absorb` 打开只读库后设置 `PRAGMA busy_timeout = 5000`。
     - `settings.js` 与 `polled.js`：改为 `.tmp` + `renameSync` 原子写。
     - `sources/{codex,antigravity,workbuddy}.js`：打开外部只读库后设置 `PRAGMA busy_timeout = 1000`。
     - `quota/codex.js`：`statSync` 容忍扫描途中文件被删除；`quota/claude-window.js`：清理已删除文件的内存缓存。

### 低严重度与边界防护

10. **路径安全、IPC 保护与文件名清理**
    - `src/core/assets.js`：拒绝含 `\0` 空字节的路径。
    - `src/main/index.js`：`handleProtocol` 捕获畸形百分号编码返回 `400`；`snapshot` / `turns` / `import-data` 调用前执行 `ensureEngine()`；`turns` 校验 `Array.isArray(ids)`；`refreshQuotas` 增加 `.catch(() => {})` 防止未捕获拒绝；导出 CSV 和保存 PNG 文件名通过 `safeName` 清理 Windows 非法字符。
    - `scripts/demo-server.js`：捕获畸形 `decodeURIComponent` 返回 `400`。

11. **渲染层时间边界、CSV 转义与弹窗事件隔离**
    - `src/renderer/data.js`：`this.today = Math.max(0, this.indexOf(this.now))`，防止时区偏移导致 `base` 晚于当天时 `today` 为负、`presetRange('all')` 返回 `null`。
    - `src/renderer/grids.js` 与 `src/renderer/charts/{plot,overview}.js`：`strataSeries` 在 `last < first` 时返回空数组；`rhythmGrid` 和 `hourlyBins` 过滤 `0..23` 之外的小时；柱宽/格宽/图宽均夹取最小值 `1`。
    - `src/renderer/csv.js`：`cell()` 兼容 `null`/`undefined`，并对前导换行/空格加公式字符（`= + - @`）补单引号防注入。
    - `src/renderer/plans.js`：`payback()` 改为取 `rows` 中最小日期，不再隐含依赖输入数组已排序。
    - `src/renderer/panels/quota.js`：`estimateRow` 将 `elapsed` 夹取在 `[0, 100]`，避免 `now < start` 输出负宽度。
    - `src/renderer/panels/session.js`、`settings.js`、`card.js`、`app.js`：`dialog.dataset.panel` 隔离弹窗 `change` 事件，避免战报或会话抽屉的控件误触发设置保存；`localStorage` 读取加 `try/catch`；`keepFocus` 对 `document.activeElement` 判空；`session.js` 容忍无效轮次时间戳。
    - `src/renderer/panels/card.js`：转义 `t('unit.tokens')`，图标读取增加 `response.ok` 与异常兜底，`toPng` 按 SVG 固有宽高输出以同时支持标准版式（`1080×1350`）与年度总结版式（`1080×1440`）。

## 二轮重审发现与修复

一轮完成后进行了逐行 diff 复审与极端边界探测，额外确认并修复以下问题（全部先补失败回归测试，再最小修复通过）：

1. **Windows 盘符大小写导致 `importData` 同目录检测绕过**
   - 位置：`src/core/import.js`（`sameDir`）。
   - 根因：Windows 上 `realpathSync('d:\\...')` 与 `realpathSync('D:\\...')` 保留调用方传入的盘符大小写，直接 `===` 比较会返回 `false`。
   - 修复：Windows 平台下改用大小写不敏感比较。
2. **`mergeHours` 遇到 `0 token` 但非 `0 cost` 的旧数据时可能除零或产生 `NaN`/`Infinity`**
   - 位置：`src/core/history.js`（`mergeHours` 内 `price()`）。
   - 修复：对 `delta === 0` 和 `row.tokens <= 0` 显式保护，仅接受有限非负单价，否则回退 `0`。
3. **`projectOf` 未处理 Windows 长路径前缀、`file://localhost/` 与带末尾斜杠的 `home`**
   - 位置：`src/core/normalize.js`（`projectOf`）。
   - 修复：剥离 `file://localhost/`、`\\?\`（归一化后的 `//?/`）以及 `home` 末尾斜杠，确保 `D:\项目`、`\\?\D:\项目`、`file://localhost/D:/%E9%A1%B9%E7%9B%AE` 统一归并。
4. **`antigravityTurns` 未校验 `tool_calls` 为数组及元素判空**
   - 位置：`src/core/turns/antigravity.js`。
   - 修复：增加 `Array.isArray(row.tool_calls)` 与 `call?.name` 校验。
5. **主进程设置变更与导出文件名兜底加固**
   - 位置：`src/main/index.js`。
   - 修复：`safeName(name, fallback)` 处理空串/`.`/`..`；`settings` 回调与定时器的 `refreshQuotas()` 增加 `.catch(() => {})`；切换风格或主题时同步 `window.setBackgroundColor(...)`。
6. **`turns.nth` / `turns.detail` 空时间戳多余逗号**
   - 位置：`src/shared/i18n/zh-CN.js`、`src/shared/i18n/en.js`。
   - 修复：当 `time` 为空时不再留下前导或尾随逗号。
7. **`cardSvg` 变量替换误伤未知工具名中的字面 `var(--bg)`**
   - 位置：`src/renderer/panels/card.js`（`resolveVars`）。
   - 修复：仅替换 `fill="..."` 和 `stroke="..."` 属性内的 `var(--...)`。
8. **年度总结战报二轮视觉与文案精修**
   - 同年区间头部去掉重复年份（`6 月 4 日 到 12 月 30 日`），跨年区间与峰值日期保留年份。
   - 中文演变区间去冗余空格与重复“月”字（`6–7 月 Claude Code`）；单主力工具区分连续满月（`连续 N 个月位居第一`）与中间存在空档月（`领跑全部 N 个活跃月`）。
   - 14 个月以上跨年刻度按 `crossYear ? 8 : 12` 稀疏化并避让末尾，实测相邻刻度间距 ≥ 95px 不重叠。
   - 长工具名三段演变改用 CJK/ASCII 视觉宽度估算（`visualLen` / `clipVisual`）自适应字号，确保 `GitHub Copilot CLI → DeepSeek Harness → Antigravity` 完整显示不截断。
   - 单日区间省略冗余的“活跃日均”；条形图底轨改用具体色值 `var(--line)`（`opacity=".45"`），去除对 `--track` 的依赖；网格线调整为 `50%` 与 `100%` 虚线并与峰值圆点对齐。

## 三轮复核

1. **无会话编号用量的修复有代价**：前面“高严重度”第 1 条堵住了重复计算，但消失之后同一小时里真正的新用量会被当成恢复的，应为 `150` 时得到 `100`，之后也补不回来。这符合“宁可少算，不重复算”，已写进 `docs/architecture.md`。
2. **原来的随机模拟测不到这条修复**：模拟里的会话都有编号，所以“1000 轮 0 失败”不能算它的证据。现在 `tests/simulation.test.js` 多了一组没有会话编号的模拟，换回旧的 `history.js` 后用 `ROUNDS=1000` 跑会报重复计算（默认轮数少，不一定碰得到）。
3. **仍有一种极少见的重复计算**：消失和新增撞在同一次刷新里，消失的又在一小时内回来。没有再改算法，模拟里排除了这种情况，文档里写明了。
4. **年度总结改为固定用整年数据**：以前跟着所选时间走，只选一个月也写“年度总结”。同时去掉了工具演变，加上主力模型；工具列前三名、模型列前六名，其余合成“其他”；四项主要数字下面的具体日期和占比默认不显示。上面二轮第 8 条里关于演变文案和跨年刻度的内容因此不再适用。

## 暂缓建议（架构权衡与观察）

- **`grok-build.js` 中 `dayOf()` 使用 UTC 日期去重**：当 Cursor 官方缓存与 Grok Build 日志同时跨越本地午夜时，按 UTC 切分可能导致边缘小时的归属差异。因需要同步评估 `tokscale` 自身的时区匹配逻辑，本轮未改动既有策略。
- **长期多年度数据库的 WAL 文件体积维护**：当前数据库采用 WAL 模式且依赖 SQLite 默认自动 checkpoint，多年积累后建议在低峰期或升级备份前观察 `-wal` 体积，必要时评估是否补充显式 `wal_checkpoint(PASSIVE)`。
- **Claude 5 小时窗口仍为经验推算**：受官方接口限制，未开启命令行 OAuth 查询时继续严格按项目规范在界面标明“推算”。
- **外部工具 `tokscale` 升级回归**：当前 `package.json` 已锁定 `@tokscale/cli` 为 `4.27.2`，后续升级仍需按 `AGENTS.md` 使用真实数据副本核对总览、明细与小时合计一致。

## 验证证据

- 回归测试（TDD 红阶段）：
  - 一轮：`tests/audit.test.js` 新增 21 项用例，修复前精准捕获 19 项失败。
  - 二轮：`tests/audit.test.js` 与 `tests/looks.test.js` 新增 9 项用例，修复前全部捕获失败。
- 全量单元测试（含两轮审计修复 + 年度总结战报与 i18n/样式/对比度测试）：
  - 命令：`npm test`
  - 结果：`tests 280`，`suites 55`，`pass 280`，`fail 0`，`skipped 0`（耗时约 13.1 秒）。
- 高轮次随机模拟（二轮修复后重跑）：
  - 命令：`$env:ROUNDS='1000'; node --test tests/simulation.test.js`
  - 结果：`pass 2`，`fail 0`（随机模拟 65.9 秒，随机导入 13.2 秒，总耗时 79.4 秒）。
- 浏览器视觉复核与真实 PNG 导出校验（`npm run demo`，端口 `4174`，视口 `1440×900`）：
  - 覆盖全部 12 组组合（`slate` / `core` / `ink` × `light` / `dark` × `zh-CN` / `en`），控制台 0 报错；二轮复核了 `slate/dark/zh-CN`（含/不含费用及单日 `today`）、`core/light/zh-CN`、`core/dark/en`、`ink/light/en`、`ink/dark/zh-CN`、`slate/light/en`。
  - 通过页面“保存图片”实际导出的 PNG 文件已做二进制文件头与尺寸核验，并直接读图复核：
    - `tokstrata-2026-06-04-2026-12-30.png`：`89 50 4e 47 0d 0a 1a 0a`，`1080×1350`，`255,532` 字节。
    - `tokstrata-annual-2026.png`：`89 50 4e 47 0d 0a 1a 0a`，`1080×1440`，`244,405` 字节。
