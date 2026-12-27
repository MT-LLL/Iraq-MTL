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

项目工作簿中的链接使用 `New ProjectId`。采集器在下载清单后复用已登录的 MEED 会话，逐个访问 `Projects/Overview/{New ProjectId}`。同一页有两个独立板块。

| MEED 来源 | 平台展示 |
| --- | --- |
| `#MAP` 下的表格 | “新闻与进展更新”按行显示日期及进展内容 |
| `#LatestNews` 下的文章 | “最新新闻”按篇显示日期、标题和页面提供的正文 |

当前项目清单中的 `LatestNews` 可能只是第一条进展的摘要。详情页不可用时，采集器只把这段文字用作进展补充，保留已保存的新闻正文。两个板块各保留最多 12,000 个字符。某个板块没有记录时，雷达会提示该板块暂无数据。独立线索详情页同时展示两个板块的内容。

- 每次最多同时读取两个详情页。详情采集最多运行 30 分钟，整个任务最多运行 45 分钟。若有详情读取失败、跳过或未读完，平台会标记本批次为部分完成。遇到限流、会话过期或连续五次失败时停止读取详情，保留清单同步。缺少新版编号或同一新版编号对应不同项目时跳过详情匹配。
- 详情读取覆盖本次导出的清单。每日候选名单之外的项目通过 `newsRefresh` 按国家和平台项目编号更新既有 MEED 线索的新闻。不会额外新增线索，也不会改变分发状态。
- 查看日志中的 `MEED overview coverage` 或批次元数据 `stats.news.overview`。其中 `checked`、`withUpdates`、`withLatest` 分别表示成功读取详情、带进展表格内容、带新闻文章的项目数。`skipped`、`failed`、`remaining` 和 `stop` 帮助定位跳过、请求失败、未读取和提前停止的原因。`MEED news coverage` 只统计工作簿原始字段。
- 已打开的详情在进入新闻页签、切回浏览器标签页、点击刷新时检查站内记录，页面可见期间每 60 秒再检查一次。手动刷新不会触发 MEED 采集。

### 只读核验单个项目

在 GitHub Actions 的 `MEED Daily Ingest` 中点击 `Run workflow`，在 `verify_news_project` 输入项目详情地址末尾的新版数字编号。只读核验会比对网页和提取结果的条数。该项目也在本次清单中时，还会在内存数据库验证更新、重复导入及中英文渲染。查看日志中的 `MEED verification` 和 `MEED verification rendered`。核验不向生产接口发送请求，不上传工作簿或正文。

仅在 main 上且不填写编号时才会执行正常的生产采集。其他分支默认只读，未填写编号时会抽样核验。

## 4. 输出和失败处理

公开仓库的采集任务只在运行期间使用原始文件。Excel、解析快照、失败截图和失败 JSON 仅在私有仓库的 main 分支执行生产采集时才会上传到 GitHub Actions。采集统计仍可在任务日志和平台的采集记录中查看。

- 采集成功后，平台会新增一条 `source_scan_runs` 记录，将符合条件的项目写入线索池，等待人工复核。
- `meed-ingest-payload.json` 保存工作簿的解析快照和详情采集统计。项目页新增的新闻正文仅发送到已授权的平台接口，不写入该快照。
- 采集失败时，请查看平台的失败扫描批次，检查 MEED 验证码、MFA、密码有效期、账号风控和下载按钮文案。私有仓库还可查看 `meed-failure.png` 和失败 JSON。

## 5. 合规提醒

该链路只应在 MEED 订阅许可允许的范围内使用。不要把 MEED 原始数据公开分享给无授权对象；伙伴推送时仍应使用平台的脱敏模板。
