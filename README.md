# 游戏补不完计划

轻量化个人游戏进度与待补清单系统，纯静态构建，直接托管于 **GitHub Pages**，通过 **GitHub Contents API** 实现全端实时同步与安全手动提交。

## 核心特性

- **单一护眼哑光深色界面**：基于 Tailwind CSS v4 + `oklch()` / `color-mix()` / `mask-image`，2 行高密度卡片 + `ResizeObserver` 最短列瀑布流。
- **半透明封面背景**：新建或编辑游戏时自动检索 Steam 官方横版头图（`460×215`）及 Wikidata/Wikipedia 封面供候选点选，抓不到或加载失败时静默回退为哑光纯色卡片。
- **默认访客只读 + 本人 PAT 鉴权**：仓库零密钥，仅本人持单仓 Fine-grained PAT 验证写权限后可编辑，修改暂存后通过底部提交栏手动提交至 `public/data/games.json`。
- **全端秒级同步**：打开或切回标签页自动通过 GitHub Contents API + `ETag` 条件请求同步最新内容，限流或离线时自动降级读取静态 `./data/games.json`。
- **三重删除撤回**：原生 Popover API 顶层 Toast「撤回」（在打开 `<dialog>` 弹窗时依然可点）+ `Ctrl/Cmd+Z` + 提交栏变更面板逐条撤回。

---

## 部署到 GitHub Pages

1. 将本仓库推送到 GitHub（默认分支 `main`）。
2. 打开仓库的 **Settings → Pages**。
3. 在 **Build and deployment → Source** 中选择 **GitHub Actions**。
4. 推送 `main` 或在 **Actions** 页面手动触发 **Deploy to GitHub Pages** 工作流，等待构建部署完成即可通过 `https://<owner>.github.io/<repo>/` 访问。

---

## 配置 Fine-grained PAT（最小权限）

为保证公开仓库安全，请使用 **Fine-grained personal access token** 并仅授予本仓库最小权限：

1. 进入 GitHub **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**。
2. 填写名称与过期时间。
3. **Repository access**：选择 **Only select repositories**，仅勾选本仓库（例如 `Unfinished`）。
4. **Permissions → Repository permissions**：
   - 将 **Contents** 设置为 **Read and write**（GitHub 会自动附带 `Metadata: Read-only`）。
   - 其他所有权限保持 **No access**。
5. 点击 **Generate token** 并复制生成的 `github_pat_...`。
6. 打开已部署的网页，点击右上角 **只读模式** 按钮，粘贴 Token 并选择保存方式（默认「仅本次会话有效」），点击 **解锁编辑** 即可开始记录并手动提交。

> 若使用自定义域名或本地调试，请在权限弹窗中展开 **仓库配置**，手动填写 `Owner`、`Repo` 与分支名（留空分支将在解锁时自动采纳仓库默认分支）。

---

## 本地开发与验证

环境要求：Node.js 24+

```bash
# 安装依赖
npm install

# 启动本地开发服务器（默认读取 public/data/games.json）
npm run dev

# 运行单元测试
npm test

# 类型检查与生产构建（自动向 dist/index.html 注入严格 CSP）
npm run build

# 本地预览生产静态产物
npm run preview
```
