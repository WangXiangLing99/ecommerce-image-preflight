# 图检：电商商品图上传前检查

这是一个用于验证需求的网页原型，不是正式收费产品。

## 目标

验证电商商家、代运营和设计交付人员是否需要在上传商品图前，批量检查：

- 图片尺寸和比例
- 文件体积
- 文件格式兼容性
- 文件名和同名文件
- 文件夹内的图片数量和问题分布

## 隐私和成本

- 所有图片在浏览器本地读取，不上传、不保存。
- 不使用 AI 模型或 API，因此没有 Token 成本。
- 当前的规则是体验示例，不代表任何平台的官方上传标准。
- 用户反馈只保存使用场景、问题描述、匿名浏览器标识和提交时间；不会保存图片或文件路径。

## 本地预览

图片检查部分可直接打开 `index.html`，也可以使用任意静态服务器预览。

```powershell
cd E:\ecommerce-image-preflight
python -m http.server 5175
```

随后访问 `http://127.0.0.1:5175`。

静态预览不包含 Cloudflare 接口，因此“提交反馈”会提示提交失败；这是正常现象。完整反馈功能需部署到 Cloudflare Pages 并绑定 D1。

### 本地测试反馈接口

首次运行时，在另一个终端依次执行：

```powershell
nvm use 23.11.1
npx wrangler d1 migrations apply FEEDBACK_DB --local --persist-to .wrangler/state
npx wrangler pages dev . --port 5176 --persist-to .wrangler/state
```

`nvm use 23.11.1` 会切换到 Wrangler 所需的 Node 版本。第二个命令出现确认提示时输入 `y`。然后访问 `http://127.0.0.1:5176`。这个命令会运行 `functions/api/feedback.js`，并把本地提交写入 `.wrangler/state` 中的本地 D1；不要再用 `python -m http.server` 测试反馈提交。

## 需求验证标准

在开发正式 MVP 前，优先收集以下有效信号：

1. 5 位目标用户愿意加入内测或留下联系方式。
2. 3 位用户提供脱敏后的真实目录结构或具体上传失败案例。
3. 3 位用户明确说明目前会在哪个环节返工。
4. 至少 1 位用户表示愿意为无限检查、平台规则或自动处理功能付费。

## 部署与反馈收集

GitHub Pages 只能托管静态页面，不能保存反馈。要启用直接反馈，请用 Cloudflare Pages 部署本仓库：

1. 在 Cloudflare 控制台打开 `Workers & Pages → D1 SQL Database → Create`，新建数据库，例如 `ecommerce-image-preflight-feedback`。
2. 打开新数据库的 `Console`，执行 [migrations/0001_create_feedback.sql](migrations/0001_create_feedback.sql) 中的 SQL。
3. 打开 `Workers & Pages → Create application → Pages → Connect to Git`，选择本仓库和 `main` 分支。
4. 构建设置选择 `None`；构建命令留空；构建输出目录填写 `.`。
5. 在该 Pages 项目的 `Settings → Bindings → Add binding → D1 database bindings` 中选择刚才创建的数据库，变量名必须填写 `FEEDBACK_DB`。
6. 完成部署。Cloudflare 会自动识别 `functions/api/feedback.js`，因此前端的 `POST /api/feedback` 会写入 D1。

部署后，每次推送 `main` 分支都可以由 Cloudflare Pages 自动发布。GitHub Pages 工作流可以保留作静态演示，但那个地址不能提交反馈。

## 查看反馈

在 Cloudflare 控制台打开 `Workers & Pages → D1 SQL Database → 你的数据库 → Console`，执行：

```sql
SELECT id, scene, message, visitor_id, created_at
FROM feedback
ORDER BY id DESC
LIMIT 100;
```

只想看哪些场景反馈最多时，执行：

```sql
SELECT scene, COUNT(*) AS feedback_count
FROM feedback
GROUP BY scene
ORDER BY feedback_count DESC;
```
