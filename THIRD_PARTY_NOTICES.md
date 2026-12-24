# 第三方声明 / Third-party notices

## tokscale

- 来源：https://github.com/junhoyeo/tokscale
- 用法：作为 npm 依赖 `@tokscale/cli` 调用，负责读取各工具的日志和折算价格，没有修改它的代码。安装版和免安装版里带有它的可执行文件，协议原文如下。

```text
MIT License

Copyright (c) 2025 Junho Yeo

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Token Monitor

- 来源：https://github.com/Javis603/token-monitor
- 协议：MIT，Copyright (c) 2026 Javis
- 用法：代码参考了它的实现思路后重新编写，涉及下面几处，没有直接复制代码文件。README 里的大部分工具图标来自它，见下面的“工具图标”。
  - `src/core/quota/claude.js`：Claude 额度接口的地址、请求头和字段含义。
  - `src/core/quota/antigravity.js`：调用 `agy` 查额度的参数和版本界限。
  - `src/core/sources/antigravity.js`：从 `conversation_summaries.db` 读取会话标题和所属项目。
- 会话逐轮明细、订阅费对比、托盘里显示额度这几项只参考了它的功能介绍，代码是独立写的。

以后如果直接拷贝它的文件，请放进 `src/vendor/token-monitor/`，保留原文件头，并把完整的 MIT 协议文本附在这里。

## 工具图标

`docs/images/tools/` 里的图标只用在 README，不在安装包里。它们由下面两个项目的图标缩小而成，两个项目都是 MIT 协议：

- [tokscale](https://github.com/junhoyeo/tokscale) 的 `.github/assets/`：Roo Code、Crush、Codebuff、Freebuff、Mux、Aside、Empryo。协议原文见上面的 tokscale 一节。
- [Token Monitor](https://github.com/Javis603/token-monitor) 的 `.github/assets/tools-icon/`：其余全部。协议原文如下。

各工具的名称和图标是其所有者的商标，这里只用来说明支持哪些工具，不表示有合作关系。

```text
MIT License

Copyright (c) 2026 Javis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Electron

安装版和免安装版基于 [Electron](https://www.electronjs.org/)，它和 Chromium 的协议文本在安装目录的 `LICENSE.electron.txt` 和 `LICENSES.chromium.html` 里。
