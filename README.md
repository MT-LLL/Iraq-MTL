# 机会罗盘（Opportunity Compass）

面向伊拉克、约旦和黎巴嫩试点市场的机会点洞察与销售协同管理平台。

首版覆盖：经营总览、机会雷达、证据化 AI 洞察、统一评分、华为方案匹配、伙伴安全分享、六个月非独家互锁、账户审批、批量导入与审计数据模型。

## 本地运行

需要 Node.js 22.13 或更高版本。

```bash
npm install
npm run dev
```

## 验证

```bash
npm run typecheck
npm run lint
npm test
```

测试包含生产构建与本地 SQLite 业务回归。测试使用模拟投递，无需生产凭据。

机会雷达、跟踪、导出、线索分发与邮件推送使用 D1 中已持久化的机会。采集面板只读取 MEED、政府招标和 Telegram 的实际运行记录。手动采集请使用面板中的 GitHub Actions 链接。

**升级前**请阅读[内部资料迁移与验收](docs/PRIVATE_DATA.md)。联系人、伙伴经理信息与导入模板由 D1 提供，部署流程只创建表。

## 邮件与短信发送

真实发送链路已接入 Resend（邮件）与 Twilio（SMS）。本地配置项见 `.env.example`；在线密钥应作为 Sites secret 保存，不应写入源码。

- 邮件需要 `RESEND_API_KEY` 和已验证的 `RESEND_FROM_EMAIL`。
- SMS 需要 Twilio Account SID、Auth Token，以及发送号码或 Messaging Service SID。
- 每次发送会在 `push_jobs` 中记录 `sending / sent / failed` 状态、服务商消息 ID 和错误代码。
- 伙伴安全版不会包含内部评分、竞争策略、Owner 或其他伙伴信息。
