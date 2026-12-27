# MEED GitHub Actions 自动采集配置

这个工作流用于每天自动登录 MEED Projects，下载当前保存筛选页的 Excel 项目清单，解析后同步到平台 `/api/meed-ingest`。

## 1. Cloudflare Worker Secret

在 Cloudflare Worker `mssd-mtl` 的 `Settings → Variables and Secrets` 增加：

```ini
MEED_INGEST_TOKEN=生成一个至少32位的随机密钥
```

保存后重新发布 Worker。

## 2. GitHub Repository Secrets

进入 GitHub 仓库：

`Settings → Secrets and variables → Actions → New repository secret`

必须配置：

```ini
MEED_USERNAME=你的MEED账号
MEED_PASSWORD=你的MEED密码
MEED_INGEST_TOKEN=与Cloudflare里一致的随机密钥
MEED_INGEST_ENDPOINT=https://your-worker.your-subdomain.workers.dev/api/meed-ingest
```

如果 Cloudflare Access 仍然保护该 Worker，还需要二选一：

- 在 Cloudflare Zero Trust 中为 `/api/meed-ingest*` 增加 bypass/service-token 策略；
- 或创建 Cloudflare Access Service Token，并在 GitHub Secrets 增加：

```ini
CF_ACCESS_CLIENT_ID=
CF_ACCESS_CLIENT_SECRET=
```

建议配置：

```ini
MEED_PROJECT_SEARCH_URL=https://premium.meedprojects.com/Projects?recordType=Projects&Location=4000013-4000014-4000016&ProjectFields=MEEDTitle-ProfileType-MEEDCountry,MEEDCountryRegion,mEEDCityTown-Industry,Sector,SubSector-MeedContractValue,ProjectValue,NetValue,CashSpent-MEEDStage-LastUpdatedOnString-MainContractAward-MainContractCompletion
```

如果 MEED 登录页控件识别失败，再配置以下选择器：

```ini
MEED_USERNAME_SELECTOR=
MEED_PASSWORD_SELECTOR=
MEED_LOGIN_BUTTON_SELECTOR=
```

## 3. 运行方式

工作流名称为 `MEED Daily Ingest`。沿用原路径 `.github/workflows/meed-weekly-ingest.yml`，保留已有的手动触发链接和运行历史。

每天 08:30（巴格达时间，UTC+3）计划启动一次，对应 GitHub Actions 的 `30 5 * * *`（UTC 05:30）。排队、登录和下载可能延迟实际同步，完成时间以平台采集记录为准。

也可以在 GitHub Actions 页面点击 `Run workflow` 手动执行。

### 线索新闻的同步与检查

- 查看采集日志中的 `MEED news coverage` 或批次元数据 `stats.news`。其中 `latestColumn` 和 `updatesColumn` 表示项目表是否包含对应列，`extraSheets` 是可匹配的新闻附表数，`withLatest`、`withUpdates` 和 `missingBoth` 按合并父子项之前的项目行统计。
- 导出只有 `LatestNews` 时，两个页签都会展示这条新闻。后续采集到不同的新闻时，原文会保留在“新闻与进展更新”中。重复内容会去重，空值不会清除已有报道。历史记录最多保留 12,000 个字符。
- 附表按项目编号匹配，有国家信息时同时核对国家。无法唯一匹配的记录会跳过。未进入当日候选名单的项目仍可通过 `newsRefresh` 更新站内已有 MEED 线索的新闻。该操作不会新增线索或更改分发状态。批次元数据 `newsOnlyUpdated` 记录这类更新的数量。
- 打开新闻页签、返回浏览器标签页或点击“刷新新闻”时，页面会查询站内最新记录。页面可见时每 60 秒再查一次。手动刷新不会触发 MEED 下载。若两个字段均为空且没有旧记录，页面会明确提示来源暂无新闻。

## 4. 输出和失败处理

成功时：

- 下载的 MEED Excel 会作为 GitHub Artifact 保存；
- `meed-ingest-payload.json` 会保存本次解析结果；
- 平台会新增一条 `source_scan_runs` 记录；
- 符合条件的项目会写入机会池，等待人工复核。

失败时：

- 平台会记录失败扫描批次；
- GitHub Artifact 会保留 `meed-failure.png` 和失败 JSON；
- 常见原因是 MEED 验证码、MFA、密码过期、账号风控或下载按钮文案变化。

## 5. 合规提醒

该链路只应在 MEED 订阅许可允许的范围内使用。不要把 MEED 原始数据公开分享给无授权对象；伙伴推送时仍应使用平台的脱敏模板。
