# Word Lab · 背完来测，揪出“假熟词”

一款纯静态零后端依赖的英语词汇“背完后验收”工具：不用替换原有背词软件，把今天背过的词通过截图、文档或直接粘贴导入，即可通过**词义辨识 + 高频听写 + 语境填空 + 旧词复习**四步筛查“看着眼熟、一用就错”的假熟词。

- **在线网页版（GitHub Pages）**：https://starandmoon988.github.io/word-lab/

## 核心能力
- **多种导入方式**：
  - 考纲内置核心词库（雅思、大学四级、大学六级、考研英语、商务英语、托福）；
  - **上传截图**（支持多张图片 / `Ctrl+V` 粘贴），浏览器本机离线 OCR 提取英文单词；
  - **上传文档**（TXT / MD / CSV / TSV / Word / PDF，支持扫描版 PDF 按 10 页快测与后台静默续识剩余页数）。
- **轻量节奏控制**：支持自定义每日背诵词数、正序/倒序/打乱、英音/美音切换、四步全流程测试或快速自测。
- **错题闭环**：`错词挑战`（优先高频错词 / 全覆盖）、`错题总表` 搜索与发声、一键标为已掌握、导出 `.xlsx` 错题本。
- **隐私安全**：图片与扫描 PDF 文字识别全部在本机浏览器离线完成；学习进度保存在本地，支持在 `⚙ 设置` 中导出/导入 JSON 备份。

## 仓库目录结构
- `index.html`：Word Lab 单文件前端主应用（含本地离线 OCR、PDF 解析、SRS 复习与 Excel 导出）
- `chatgpt-gpt/`：ChatGPT Custom GPT（`Word Lab · 假熟词检测官`）完整部署包（配置说明、考纲知识库、512×512 头像与 OpenAPI Action Schema）
- `functions/api/dict.js`：Cloudflare Pages `/api/dict` 在线词典代理云函数
- `netlify/` & `netlify.toml`：Netlify Functions 在线词典代理及路由配置
- `assets/brand/`：品牌 Logo、SVG 图标与品牌规范页
- `docs/`：用户使用说明、小红书首发推广文案、本地化与商业化方案
- `tests/`：OCR 与题型回归测试脚本
- `server.ps1`：Windows 本地开发静态与 `/api/dict` 代理服务（默认 `http://127.0.0.1:8766/`）
