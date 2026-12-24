# 第三方声明

## tokscale

- 来源：https://github.com/junhoyeo/tokscale
- 协议：MIT，Copyright (c) 2025 Junho Yeo
- 用法：作为 npm 依赖 `@tokscale/cli` 调用，负责读取各工具的日志和折算价格，没有修改它的代码。

## Token Monitor

- 来源：https://github.com/Javis603/token-monitor
- 协议：MIT，Copyright (c) 2026 Javis
- 用法：参考了它的实现思路后重新编写，涉及下面几处，没有直接复制文件。
  - `src/core/quota/claude.js`：Claude 额度接口的地址、请求头和字段含义。
  - `src/core/quota/antigravity.js`：调用 `agy` 查额度的参数和版本界限。
  - `src/core/sources/antigravity.js`：从 `conversation_summaries.db` 读取会话标题和所属项目。

以后如果直接拷贝它的文件，请放进 `src/vendor/token-monitor/`，保留原文件头，并把完整的 MIT 协议文本附在这里。
