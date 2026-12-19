# Word Lab · 假熟词检测官

**[打开免费版](https://starandmoon988.github.io/word-lab/free/)**　免登录，全部功能免费。测词义、听写和语境，找出假熟词。

## 第一次使用

1. 点击「填入示例词」，或粘贴自己的词表，每行一个英文单词或短语。
2. 选择「开始测试」。想避免提前看到拼写，可以勾选先听写。赶时间可选「快速自测」。
3. 猜对的题也能勾选「不确定，留待复测」。结束后查看诊断，按错因复测，或导出 Excel 错题本。

首页提供个人专属试卷、两份词表交叉分析、复习间隔推荐。分享邀请只包含例题和正式网址。

## 记录与备份

学习记录保存在当前浏览器，清理站点数据前请导出 JSON。换设备或入口后可在设置中恢复备份，恢复会替换当前记录。听写依赖设备语音，部分文档识别组件需要联网。开启在线查词后，查询词可能发送到第三方词典。

[查看旧版记录](https://starandmoon988.github.io/word-lab/?legacy=1) · [正式入口](https://starandmoon988.github.io/word-lab/free/)

## 发布文件

- `free/index.html` 为对外发布的单文件网页。
- `index.html` 引导访问者进入免费版，保留旧版记录查看入口。
- 其余目录包含历史方案与开发资源，当前网页不需要注册、短信、付费或 AI 接口。

- `chatgpt-gpt/`：ChatGPT Custom GPT（`Word Lab · 假熟词检测官`）完整部署包（配置说明、考纲知识库、512×512 头像与 OpenAPI Action Schema）
- `functions/api/dict.js`：Cloudflare Pages `/api/dict` 在线词典代理云函数
- `netlify/` & `netlify.toml`：Netlify Functions 在线词典代理及路由配置
- `assets/brand/`：品牌 Logo、SVG 图标与品牌规范页
- `docs/`：用户使用说明、小红书首发推广文案、本地化与商业化方案
- `tests/`：OCR 与题型回归测试脚本
- `server.ps1`：Windows 本地开发静态与 `/api/dict` 代理服务（默认 `http://127.0.0.1:8766/`）