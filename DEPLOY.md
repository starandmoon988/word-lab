# Word Lab 内测与商业部署手册

本版所有学习者均须短信验证后进入，首次验证自动注册，基础学习永久免费。必须通过 Node 服务托管。单独打开 index.html 或直接发布到 GitHub Pages 只能显示未开放提示。请先在独立测试域名验证，保留旧站供用户导出历史。

## 1. 本机运行

使用 Node.js 24。在包含 package.json 的文件夹执行以下命令。

```sh
npm ci --ignore-scripts --omit=optional
npm test
npm run preflight
npm start
```

未配置短信时仅显示未开放提示。无凭据可运行自动化测试。配置后用 node --env-file=.env preflight.mjs --pilot 检查短信参数是否存在，再验证真实收发。自检不会发送短信。

如需启用服务，复制 .env.example 为 .env 并在本机填写。启动时用 `node --env-file=.env server.mjs`，自检用 `node --env-file=.env preflight.mjs`。不要提交密钥、数据库或带联系方式的导出文件。Node 未自动读取 .env 时，npm start 使用进程环境。

## 2. 版本与数据迁移

- 原站先导出学习 JSON。旧格式仅含原有进度，个人词库的原始文档需另存。新格式会保存个人词库和学习记录，排除反馈与调研联系方式。
- 新域名与旧域名的浏览器存储独立。到新站的设置中导入备份，检查错词数、历史与自建词库。恢复会替换当前记录，先备份目标设备。请只使用本人或可信来源的备份。
- 本机数据不会随账号退出而清空。多人共用电脑应使用不同的浏览器配置。云备份为手动整份上传和恢复，不自动合并。上传前在本机以 PBKDF2 和 AES-GCM 加密，备份口令不能找回，上传上限约为 4 MB 密文请求。会员过期后仍可下载或删除已有备份。
- 默认每批 10 词，每批最多 200 词，当日批次不限。导入、听写、词形练习、复测、完整 Excel 和本地备份均免费。内置词表为示例，部分考试共用词条。周报的三项通过要求词义、听写和语境均跨日确认，未覆盖的词不计入。

## 3. 部署

单实例 Node + SQLite。仅把网站根路径代理到 Node。设置 PUBLIC_ORIGIN 为完整 HTTPS 源，不带路径和尾斜线，设置 DATA_DIR 为可写持久化路径。反向代理限制请求体约 4 MB、开启 TLS 和限流。只有在代理会覆盖 X-Real-IP 且源站不能被外部绕过时才使用 TRUST_PROXY=yes。健康检查为 GET /api/session。

```sh
docker build -t word-lab:pilot .
docker volume create wordlab-data
docker run --name wordlab --restart unless-stopped --env-file .env -e BIND=0.0.0.0 -e DATA_DIR=/data -e PORT=3000 -p 127.0.0.1:3000:3000 -v wordlab-data:/data word-lab:pilot
```

Docker 为可选方案。部署包不包含真实域名、证书和第三方凭据。启动后从未登录窗口开始，先验证登录，再测试语言切换、导入与错误提示，再开放内测。后端不托管仓库原有 Cloudflare 词典函数。联网查词默认关闭，可在“数据与隐私”打开。启用前核实各第三方接口的授权、可达性和数据传输条件。手机号交给配置的短信服务商处理。付款跳转 Stripe 托管页。保留依赖许可文件，核实词库、音标、例句及 OCR 训练数据的分发和商用权。

## 4. 分阶段启用

| 功能 | 配置与验收 |
|---|---|
| 收集反馈 | FEEDBACK_ENABLED=yes。用户确认后才提交，服务端本地存储 90 天并按小时清理。经营者应配置隐私说明与支持邮箱。调研助手的需求记录仍仅在本机保存。 |
| 使用统计 | METRICS_ENABLED=yes 和 APP_SECRET。默认不同意。由用户主动在“数据与隐私”勾选。仅记录随机浏览器标识的摘要、UTC 日和事件类型，按日去重，保留 90 天。取消时请求删除。 |
| 手机登录 | 至少 32 位随机 APP_SECRET，配置下文短信参数。仅在可信反向代理重写 X-Real-IP 后开启 TRUST_PROXY，否则同一代理下用户会共用限流。 |
| 支付测试 | 先确认收款主体与服务地区适用性。设置测试 STRIPE_SECRET_KEY、STRIPE_WEBHOOK_SECRET、PRICE_MINOR（最小货币单位，最低 100）、CURRENCY（usd 或 cny）、TERMS_URL、PRIVACY_URL、SUPPORT_EMAIL 和 BILLING_ENABLED=yes。页面应显示 TEST。价格由运营者指定。 |
| Webhook | 在 Stripe 测试环境注册 HTTPS 站点的 /api/webhook，订阅 checkout.session.completed、checkout.session.async_payment_succeeded、charge.refunded、charge.dispute.created。代理保留原始请求体及 Stripe-Signature。 |
| 上线 | 真实短信、测试支付、有效退款、复购、手机测试、隐私与授权核验、数据库恢复演练完成后，才将对应核验标志改为 yes。替换正式商户密钥及端点签名密钥，设置 LIVE_APPROVED=yes。运行 `node --env-file=.env preflight.mjs --live`。自检仅检查配置，不代表外部服务已通过。 |

订单按一次付款 30 天设计，已生效期间不能重复下单，不自动续费。仅在有效签名、订单号、币种、金额和支付状态吻合后开通。成功跳转不授予权限。付款返回后可刷新。全额退款或争议撤销对应订单权益。部分退款、争议胜诉恢复、重复支付和账务差异需人工核对。关闭 BILLING_ENABLED 可暂停新单，保留密钥和通知接收，避免遗漏在途订单。

## 5. 查看反馈和保留情况

仅在受控的服务器终端运行。使用与服务相同的 DATA_DIR。默认汇总报告不列联系人。

```sh
node --env-file=.env report.mjs
node --env-file=.env report.mjs --feedback
node --env-file=.env report.mjs --feedback --contacts
```

访问、开始、导入、快测完成、全测完成、查看权益和发起支付按每天不同浏览器计数。全测完成至少有一个词参与听写及语境测试。D1 与 D7 统计保留窗口内首次开始测试后第 1 或第 7 天再次开始的设备，尚未观察完的日期返回空值。跨设备会重复计数，未同意统计的用户不在分母中。订单金额为已确认且未撤销订单最小货币单位合计，未扣费用及部分退款，不可作为财务凭证。

## 6. 验收与回滚

- 运行 `npm test` 检查出题结构、跨轮诊断、登录和订单逻辑。浏览器回归需 Python、Playwright、Pillow、python-docx、reportlab、openpyxl 及 DejaVu Sans。安装 Chromium 后执行 `python tests/browser.py`，也可设置 CHROMIUM 为本机浏览器可执行文件路径。
- 真实设备要验证 Safari、Android 浏览器、内置浏览器的音频权限、英美发音、下载、分享和长扫描文档。测试中断后重新进入、断网及存储空间不足。真实第三方回调和邮件投递必须单独验收。
- 每日用 SQLite 在线备份或停服后备份完整数据目录（包括 WAL），加密保存在独立位置。保留同版本密钥并定期恢复到隔离环境。不能只复制运行中的主数据库文件。定期核对订单状态。反馈、备份与订单数据的保留和删除须写入实际运营规则。
- 回滚前关闭新单，备份数据并保留处理回调的服务。回滚至上一稳定镜像和兼容数据库，重新验证登录、备份和退款。切回静态版不会承接登录或订单。
- 本包未代替法律审核、支付机构开户、数据安全审计或生产运维。若目标市场或主体无法使用上述供应商，应先替换适配器再开放相应功能。


## 7. 短信与成本

- 目前仅支持中国大陆手机号。腾讯云仅供已具备发送资格的主体选用，使用 TENCENT_SECRET_ID、TENCENT_SECRET_KEY、SMS_APP_ID、SMS_SIGN、SMS_TEMPLATE_ID。需可用的短信签名、验证码模板与发送权限。模板仅有验证码时 SMS_INCLUDE_MINUTES=no，依次包含验证码和分钟数时填 yes。不要提交密钥。也可只配替代网关 SMS_URL 和 SMS_TOKEN，HTTPS POST Bearer，接收 {to, code, ttl}，成功返回 {"ok":true}。
- 验证码有效 5 分钟，最多尝试 5 次。单号 60 秒间隔、滚动 24 小时 3 条，同一 IP 每小时 12 条。全站 SMS_DAILY_CAP 默认滚动 24 小时 120 次请求，失败也占额度。另设服务商消费告警和限额。登录会话 30 天，公共设备主动退出。生产使用 HTTPS。禁止代理记录验证码、完整手机号和请求体。
- 学习记录按账号分区留在浏览器，清理站点数据会丢失，换设备不会自动同步。旧站没有账号归属的记录不自动关联。切换域名前导出 JSON。历史邮箱账号如有存量付费或备份，应先核实并迁移，不会自动映射至手机。密钥变更会影响身份识别。
- TRIAL_ENABLED=yes 独立开启，不要求 BILLING_ENABLED。默认不收款。北京时间每天一组五题，看中文及首字母提示拼词，答对至少 3 题为有效日。第 30 天起滚动计算近 30 天，至少 20 个有效日和 30 个不同词在两个有效日答对。每个账号仅一次手动开通，连续 168 小时，不绑卡。验证仅衡量提示拼写，和三项跨日诊断独立。不接受前端自报总分。服务端保留参与起始日及近 30 天答对的内置词编号，领取时删除明细，保留试用到期时间避免重复领取。内测中保持 WORDS 顺序不变。
- 真实短信、隐私与条款页、服务商授权、数据删除入口与人工处理渠道、目标手机浏览器、备份恢复和账号隔离均应在招募前验证。测试用短信由本地替身接收，未产生真实账单。当前 Pro 仅提供手动加密云备份，不宣传 AI 服务。

### 个人内测首选 · 阿里云号码认证服务

1. 个人实名后在 https://dypns.console.aliyun.com/ 开通「短信认证」，核实按量价格。普通短信服务的套餐不通用。参考 https://help.aliyun.com/zh/pnvs/use-cases/sms-verify-for-individual-developers 。
2. 在服务端的密钥管理中配置专用 RAM 用户 ALIYUN_ACCESS_KEY_ID 和 ALIYUN_ACCESS_KEY_SECRET，仅需调用 SendSmsVerifyCode。ALIYUN_SMS_SIGN 取当前控制台赠送的可用签名，ALIYUN_SMS_TEMPLATE 对应配套登录注册模板 100001，变量为 code 和 min。个人版短信显示平台预置签名。设置持久随机 APP_SECRET。不要在聊天、前端或仓库提交真实密钥。
3. 只配置一个短信渠道，阿里云配置完整时优先。验证码由本服务生成与比对，关闭短信自动重发。滚动 30 天全站最多发起 SMS_30D_CAP=300 次，超过后停止新发，已登录会话不受影响。预算表只保存请求时间戳，失败也占额度。该限制只针对当前实例的数据库，不是云账户总账单上限。另设云端告警。
4. 用 node --env-file=.env preflight.mjs --pilot 检查配置，先用本人手机验证一次收码、登录、刷新与退出，核对账单再启动邀请。短信、数据库、域名及托管费用分开核算。
