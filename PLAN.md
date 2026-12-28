# 游戏补不完计划 — 正式系统开发计划（Modern Web Stack）

> 本文档供新开发 Session 直接执行，用于将已验收的原型设计重构为基于**现代 Web 技术栈**、可自动构建部署到 **GitHub Pages** 的正式系统。
> **核心硬约束：本次只开发系统本身，正式数据文件 `public/data/games.json` 保持空数组 `[]`，严禁预填充任何游戏数据。**

---

## 1. 现代技术栈选型（基于本地 Node `v24` + npm `11`）

经过方案收敛，采用轻量化、零历史包袱的现代前端技术栈（纯静态产出，直接托管 GitHub Pages）：

| 层次 | 选型 | 理由 |
|---|---|---|
| **构建与开发** | **Vite 6+**（ESM 原生构建、`base: "./"`） | 极速冷启动、生产产物自动哈希分包、天然兼容 GitHub Pages 子路径 |
| **UI 与类型** | **React 19 + TypeScript 5（`strict: true`）** | 声明式组件化替代手动 DOM 拼接，严格类型约束数据模型与 GitHub API 响应 |
| **现代 CSS** | **Tailwind CSS v4（`@tailwindcss/vite`，CSS-first `@theme`）** + 原生 CSS 特性 | 零 `tailwind.config.js`；单主题哑光石墨灰蓝深色配色（拒绝死黑与浅色多主题冗余），直接使用 **`oklch()`** 感知均匀色域、**`color-mix(in oklch, ...)`**、**`mask-image`** 与 **`@starting-style`** 入场动效 |
| **现代 Web API** | 原生 **`<dialog>`**（`showModal()` / `::backdrop`）、原生 **Popover API（`popover="manual"`）**、**`ResizeObserver`**、**`structuredClone()`**、**`crypto.randomUUID()`**、**`AbortController`**、**`TextEncoder` / `Uint8Array.toBase64`** | 淘汰手写 div 蒙层、`z-index` 堆叠冲突、`window.resize` 监听、`JSON.parse(JSON.stringify)`、`Date.now()` 拼 ID、`unescape()` Base64 等陈旧写法 |
| **测试校验** | **Vitest** + `tsc --noEmit` | 与 Vite 共享配置，对 Diff 引擎、撤回栈、UTF-8 Base64 编解码、GitHub API 状态码分支做单元测试 |
| **CI/CD 部署** | **GitHub Actions**（`actions/deploy-pages@v4`） | 推送 `main` 或网页提交 `public/data/games.json` 后自动构建并发布 Pages |

---

## 2. 已验收的视觉与交互基线（必须 1:1 复刻，严禁随意加功能）

当前工作区已有通过验收的静态原型（[style.css](file:///e:/GitLab/Unfinished/style.css)、[app.js](file:///e:/GitLab/Unfinished/app.js)），新 Session 在迁入组件时**可读取其视觉数值与 9 个平台 SVG 路径作为参考，迁移完成后删除原型旧文件**（`preview.html`、`data.js` 及根目录旧版 `style.css` / `app.js`）。

### 严守的设计边界（Anti-Bloat）
- **不要加**：浅色主题/多主题切换、竖版大海报卡片（严禁把卡片撑高破坏瀑布流密度）、评分、游玩时长、发售日期、KPI/统计看板卡片、霓虹渐变/玻璃拟态特效、Emoji、任何外部 CDN/字体库。
- **单一护眼深色配色（非死黑）**：
  - 全站固定为柔和耐看的**哑光石墨灰蓝深色主题**（`color-scheme: dark`）：页底 `#1C1F24`、卡片 `#23272E`、弹窗 `#2A2F38`、柔白主字 `#EEF1F6`、琥珀黄进行中 `#E0A352`、鼠尾草绿已补完 `#62AD82`、冷灰蓝长期 `#7FA2D0`。
- **半透明游戏封面背景（动态抓取 + 纯色兜底）**：
  - 卡片保持紧凑 2 行瀑布流尺寸，将游戏封面作为**卡片底层背景**，使用现代 CSS **`mask-image` 左淡右实渐变蒙版**：
    - 左侧标题区渐淡融进 `#23272E` 石墨卡片底色，保证 `15px` 游戏名超高对比清晰可读；中右侧通透展示游戏封面原图（`opacity ~0.76`）。
    - **悬停反馈**：**严禁缩放/放大背景图**；悬停时通过清晰的卡片四周高亮描边 + 轻外环阴影反馈聚焦状态（长期卡使用冷灰蓝高亮环）。
    - 有封面卡片的平台胶囊、进度条轨道与轨迹档位使用磨砂实底（`backdrop-filter: blur(6px)`）+ 轻量底部渐变，确保 `0 / 25 / 50 / 75 / 完 / ∞` 始终锐利清晰。
  - **技术实现（保持严格 CSP 零内联 `style`）**：
    - 严禁使用 `style={{ backgroundImage }}`（会违反严格 `style-src 'self'`）；改用绝对定位底层 `<img className="card-cover-img" loading="lazy" decoding="async" referrerPolicy="no-referrer" alt="" aria-hidden="true" />`（挂载 CSS `mask-image` + `object-fit: cover`）+ 轻底部过渡层 `div.card-cover-scrim`，内容层 `z-index: 1`。
  - **新建 / 编辑时即时动态抓取（高清横版优先，纯前端免密钥双路 CORS）**：
    1. **CheapShark API**（原生 CORS、免密钥）：命中英文 / PC Steam 游戏拿到 `steamAppID` 后，**直接升级为 Steam 官方横版高清头图** `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${steamAppID}/header.jpg`（`460×215`，`2.14:1` 宽幅完美契合紧凑卡片比例）。
    2. **Wikidata（`P1733` Steam AppID）+ 中文/英文 Wikipedia（`pageimages`, `pithumbsize=480`, `origin=*`）**（原生 CORS、免密钥）：覆盖中文游戏名与 Switch / PlayStation / 3DS 独占作品（有 `P1733` 时同样优先升级为 Steam `header.jpg`，主机独占用 `480px` 维基封面）。
  - 弹窗内输入标题防抖自动检索（或点「匹配封面」），展示 3–5 个横版候选封面一键点选，并支持手贴 HTTPS 链接或「清除封面」；**抓不到或图片失效（`onError`）时静默回退为干净的默认哑光纯色卡片**，绝不破图。
  - 确认后将 `cover` URL 持久化写入 `public/data/games.json`，日常打开页面**零搜索请求**。
- **统一进度架构**（无分家 Tab）：
  - 所有游戏统一由 `progress: 0 | 25 | 50 | 75 | 100 | "endless"` 驱动：
    - `0`（未开坑，中性深灰）
    - `25 / 50 / 75`（进行中，暖琥珀黄）
    - `100`（已补完，沉稳鼠尾草绿）
    - `"endless"`（长期游玩 / 肝硬化，冷灰蓝 + `∞` 图标）
  - 筛选栏：`全部` / `进行中`（二级筛选 `75% / 50% / 25% / 待补 DLC`） / `未开坑`（二级筛选 `仅优先 / P1 / P2 / P3`） / `∞ 长期` / `已补完`；下方为平台筛选（带 9 种矢量图标，选 `PC` 展开商店二级筛选）；右上仅保留 `/ 搜索游戏`，**无**多余分组切换器。
- **高密度 2 行卡片 + 最短列 Flex 瀑布流**：
  - 第 1 行：`15px / 600` 高对比标题（左）+ 优先级徽标 + 带矢量 SVG 图标的平台胶囊标签 + 轻编辑按钮（右）。
  - 第 2 行：`19px` 紧凑细进度条（`0 / 25 / 50 / 75 / 完` + `∞`）；经过轨迹为极淡浅色，**当前选中档为实心高对比反字**；编辑态不重复显示 `已补完 / 75%` 文字（仅访客只读态在 4 段细条旁保留极简数值）。
  - **最短列 Flex 瀑布流**（由 `ResizeObserver` 计算 `4 / 3 / 2 / 1` 列）：首行从左到右，后续填入当前最矮列，单卡贴合自身内容高度，加再多 DLC 也不拉扯同行卡片。
- **统一新建 / 编辑 `<dialog>` 弹窗（零 `<select>` 下拉框）**：
  - `+ 添加` / `N` 快捷键与点击卡片标题共用同一个原生 `<dialog>` 弹窗；平台（多选 + 图标）、进度、优先级全部是一键点选标签，支持子项 DLC 与极短备注。
- **三重删除撤回**：
  - 删除卡片或移除 DLC 后：① 顶部弹出 6.5s 可点「撤回」Toast——**必须使用原生 `popover="manual"` + `showPopover()`**，确保即使在 `<dialog.showModal()>` 处于浏览器 Top Layer 打开时（如弹窗内移除 DLC），Toast 仍处于最顶层且 100% 可点击；② 支持 `Ctrl/Cmd+Z` 随时撤回；③ 底部提交栏「查看变更」面板每条记录右侧均可单独「撤回」。
- **触屏多端友好**：
  - 在 `@media (hover: none)` 触屏设备下，卡片编辑按钮保持可见（不依赖桌面 hover），确保手机/平板/SteamDeck 端编辑流畅。
- **禁止自动保存**：
  - 所有修改先暂存，通过底部手动提交栏「查看变更 / 放弃 / 提交到 GitHub」显式确认；有未提交改动时关闭页面触发 `beforeunload` 提示。

---

## 3. 目标工程结构

```text
Unfinished/
├── .github/
│   └── workflows/
│       └── deploy.yml             # GitHub Actions 自动构建与部署 Pages
├── public/
│   └── data/
│       └── games.json             # 正式数据文件（初始为空列表 []）
├── src/
│   ├── main.tsx                   # React 19 入口
│   ├── App.tsx                    # 顶层布局、快捷键与页面编排
│   ├── styles/
│   │   └── app.css                # Tailwind v4 (@import "tailwindcss") + @theme OKLCH 令牌 + <dialog> 动效
│   ├── types/
│   │   └── game.ts                # 严格 TS 类型（Game, SubItem, ProgressLevel, PlatformPreset, DiffItem, UndoEntry）
│   ├── constants/
│   │   └── platforms.ts           # 9 种平台常量、筛选配置与仓库默认配置解析
│   ├── services/
│   │   ├── github.ts              # GitHub Contents API 客户端（实时同步、ETag 缓存、鉴权、提交、409 冲突处理）
│   │   ├── coverSearch.ts         # 双路免密钥 CORS 动态封面抓取（Steam header.jpg 460×215 + Wikidata/Wikipedia 480px）
│   │   ├── base64.ts              # 现代 UTF-8 Base64 编解码（Uint8Array.toBase64 + TextEncoder 兜底）
│   │   └── storage.ts             # Token 与 ETag/数据缓存持久化封装
│   ├── domain/
│   │   ├── status.ts              # 统一状态归类、筛选、排序与数据规范化校验
│   │   └── diff.ts                # 改动计算、单条撤回与 Commit Message 生成
│   ├── hooks/
│   │   ├── useGameStore.ts        # 核心状态机（committedGames / games / sha / undoStack / 手动提交）
│   │   └── useColumnCount.ts      # ResizeObserver 驱动的响应式瀑布流列数 Hook
│   └── components/
│       ├── TopBar.tsx             # 标题、计数、添加、权限状态按钮（无主题切换）
│       ├── FilterToolbar.tsx      # 进度筛选、二级筛选、平台图标筛选与搜索框
│       ├── MasonryBoard.tsx       # 分区折叠与左到右最短列 Flex 瀑布流
│       ├── GameCard.tsx           # 2 行紧凑卡片（半透明封面背景层、标题、平台标签、DLC 子项、进度条）
│       ├── CardCover.tsx          # 底层 <img> 游戏封面（CSS mask-image 左淡右实渐变蒙版 + 轻底部过渡，失败静默退回纯色卡片）
│       ├── ProgressBar.tsx        # 编辑态分段等级按钮 + 只读态细条（复用至 DLC 迷你条）
│       ├── PlatformIcon.tsx       # 9 种平台专属内联 SVG 矢量图标组件 + ∞ 图标
│       ├── GameDialog.tsx         # 原生 <dialog> 统一新建/编辑弹窗（无下拉框）
│       ├── AuthDialog.tsx         # 原生 <dialog> Fine-grained PAT 权限校验与安全说明弹窗
│       ├── CommitBar.tsx          # 底部手动提交栏 + 逐条撤回 Diff 面板
│       └── Toast.tsx              # 原生 popover="manual" 顶层 Toast + 一键「撤回」按钮
├── tests/
│   ├── base64.test.ts             # 中文/特殊字符 UTF-8 Base64 往返测试
│   ├── status-and-diff.test.ts    # 统一归类、筛选、Diff 计算与单条撤回测试
│   └── github.test.ts             # Mock fetch 覆盖 200 / 304 / 401 / 403 / 404 / 409 冲突处理
├── .gitignore                     # 忽略 node_modules/、dist/、.vite/、.env*（严禁忽略 public/data/games.json）
├── index.html                     # Vite HTML 入口
├── vite.config.ts                 # Vite + React + Tailwind v4 + 生产环境严格 CSP 注入插件
├── tsconfig.json                  # TypeScript strict 配置
├── package.json
└── README.md                      # 中文部署与 Fine-grained PAT 最小权限配置指南
```

---

## 4. 数据 Schema 与空系统约定（`public/data/games.json`）

### 4.1 初始文件（必须保持空系统）
```json
{
  "version": 1,
  "updatedAt": null,
  "games": []
}
```

### 4.2 TypeScript 领域模型（`src/types/game.ts`）
```ts
export type PlatformPreset =
  | "PC · Steam"
  | "PC · Xbox"
  | "PC · Epic"
  | "PC · UbiSoft"
  | "PC · ThirdParty"
  | "PlayStation"
  | "SteamDeck"
  | "Switch"
  | "new 3DS";

export type FiniteProgress = 0 | 25 | 50 | 75 | 100;
export type GameProgress = FiniteProgress | "endless";
export type PriorityLevel = 1 | 2 | 3 | null;

export interface SubItem {
  id: string;
  title: string;
  progress: FiniteProgress;
}

export interface GameItem {
  id: string;
  title: string;
  cover: string | null;      // 持久化封面 URL；null 或加载失败时静默回退为默认哑光纯色背景
  platforms: PlatformPreset[];
  progress: GameProgress;
  priority: PriorityLevel;
  note: string;
  children: SubItem[];
}

export interface GamesDocument {
  version: 1;
  updatedAt: string | null;
  games: GameItem[];
}
```
- **空状态体验**：当 `games.length === 0` 且无筛选条件时，只读态展示 `暂无游戏记录`；解锁编辑态展示 `暂无游戏记录，点击右上角「+ 添加」或按 N 开始记录`（并附一个简洁的 `+ 添加第一款游戏` 按钮）。

---

## 5. 安全、鉴权与 GitHub API 架构

### 5.1 仅本人可提交 & 全端秒级最新同步
1. **代码零密钥**：仓库内不存放任何 Token/密码，公开仓库也安全。
2. **全端打开即最新（零 Pages CDN / 构建延迟）**：
   - 静态 Pages 产物与 `raw.githubusercontent.com` 都有 30 秒～5 分钟缓存延迟，因此**所有端（无论是否解锁编辑）首选直连 GitHub Contents API 实时拉取**：
     `GET https://api.github.com/repos/{owner}/{repo}/contents/public/data/games.json?ref={branch}`（`cache: "no-cache"`）。
   - **ETag 条件请求（`If-None-Match`）与缓存一致性**：
     - 仅在 `localStorage` 存在对应仓库的有效 `{ etag, sha, data }` 缓存时才附带 `If-None-Match`；收到 `304 Not Modified`（空响应体）时直接返回本地缓存（已登录端配额 5,000 次/小时，未登录端 60 次/小时且 ETag 省流）。
     - `PUT` 提交成功后，**立即清除旧 `ETag` 并用新 `sha` 与最新数据刷新本地缓存**，避免后续同步读到陈旧缓存。
   - **本地调试与永不白屏兜底**：
     - 本地 `npm run dev` 尚未配置 `owner/repo` 时，跳过 `api.github.com` 直接读取 `./data/games.json`，避免控制台报无意义 404。
     - 线上若未登录端偶遇 API 限流（`403`）或网络异常，自动无缝降级读取 GitHub Pages 静态文件 `./data/games.json`。
   - **多端切换自动同步（`visibilitychange`）**：手机/电脑切回已打开的标签页时自动静默比对远程 `ETag` / `sha`——本地无未提交改动则无感刷新为最新；本地有未提交改动则绝不覆盖，轻提示「其他设备有新提交」。
3. **默认访客只读 + Fine-grained PAT 真实验证**：
   - 页面打开默认 `isUnlocked = false`，不保留原型的「模拟切换编辑模式」按钮。
   - Fine-grained PAT 仅授权目标单仓库的 `Contents: Read and write`（`Metadata: Read-only` 会由 GitHub 自动附带）。
   - 解锁时调用 `GET https://api.github.com/repos/{owner}/{repo}` 校验 `permissions?.push === true`，若用户未显式指定分支则自动采纳 `default_branch`（兼容 `main` / `master`）：
     - `401`：Token 无效或已过期
     - `403`：缺少写权限（请确认已勾选 `Contents: Read and write`）
     - `404`：仓库不存在或 Fine-grained Token 未选中该仓库
   - 提交 `PUT` 时若仍遇 `403`（如 Fine-grained Token 仅勾选了 `Contents: Read-only`），精准提示重新生成并勾选 `Contents: Read and write`，同时保留全部未提交改动。
4. **凭证生命周期**：
   - 默认存 `sessionStorage`（关闭标签页即销毁）；可选存 `localStorage`（个人设备）。
   - 一键「锁定并清除凭证」立即清空两处 Storage 并退回只读态。
5. **仓库路径自动解析**：
   - `constants/platforms.ts` 支持从 `https://<owner>.github.io/<repo>/` 自动识别 `owner` 与 `repo`（默认分支 `main`，目标路径 `public/data/games.json`）；本地调试或自定义域名时可在认证弹窗的「仓库配置」折叠区填写并本地保存。

### 5.2 手动提交与并发冲突保护
- 点击「提交到 GitHub」时调用 `PUT /repos/{owner}/{repo}/contents/public/data/games.json`：
  - Body：`{ message, content: encodeUtf8Base64(jsonText), branch, ...(sha ? { sha } : {}) }`
  - JSON 格式化为 `JSON.stringify(doc, null, 2) + "\n"`，确保 Git commit diff 干净清晰。
  - Commit Message 自动概括，如：`chore(games): 新增 2，更新 1，删除 1`。
  - 提交成功：立即将 `sha` 更新为响应中的 `content.sha`，清空 `undoStack` 与待提交状态（连续提交无需等待 Pages 重建）。
  - 提交遇到 **`409 Conflict`**（多设备并发修改导致 `sha` 过期）：**绝不清空本地未提交改动**，弹窗/提示明确告知远程有新版本，并提供「拉取远程最新」操作。

### 5.3 生产级严格 CSP（兼容 Vite 开发热更新）
- 在 `vite.config.ts` 中编写极简构建插件（`apply: "build"`），仅在 `vite build` 生产产物 `dist/index.html` 中自动注入严格 CSP：
  ```html
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data: https:; connect-src 'self' https://api.github.com https://www.cheapshark.com https://www.wikidata.org https://zh.wikipedia.org https://en.wikipedia.org; base-uri 'none'; form-action 'none';" />
  ```
- 编码红线：全站零 `dangerouslySetInnerHTML`，零 React 内联 `style={{ ... }}`（100% 走 CSS 类与 Tailwind v4），卡片底层封面 `<img>` 统一使用 `referrerPolicy="no-referrer"` + `loading="lazy"` + `onError` 静默回退纯色卡片，确保生产构建在严格 `style-src 'self'; script-src 'self'` 下零违规报错，同时开发期 `vite dev` HMR 丝滑无阻。

---

## 6. 实施步骤（供新 Session 顺序执行）

1. **保存原型参考并初始化现代工程**：
   - 读取当前 `style.css` / `app.js` 中的配色数值与 9 个平台 SVG 路径。
   - 初始化 Vite + React 19 + TypeScript + Tailwind CSS v4 + Vitest 工程（`package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`）。
   - 删除旧原型文件：`preview.html`、`data.js`、旧根目录 `style.css` 与 `app.js`。
2. **创建空数据与领域层**：
   - 写入空文件 `public/data/games.json`（`"games": []`）。
   - 实现 `src/types/game.ts`、`src/constants/platforms.ts`、`src/domain/status.ts`、`src/domain/diff.ts`。
3. **实现服务层与 Hooks**：
   - 实现 `src/services/base64.ts`、`src/services/storage.ts`、`src/services/github.ts`（含 `ETag`/`304` 与静态文件降级）、`src/services/coverSearch.ts`（CheapShark + Wikidata `P1733` -> Steam `header.jpg` + Wikipedia 480px 双路并发检索）。
   - 实现 `src/hooks/useColumnCount.ts`（`ResizeObserver`）与 `src/hooks/useGameStore.ts`（含 `structuredClone` 撤回栈、`Ctrl+Z`、`visibilitychange` 切屏静默同步、`beforeunload` 拦截与手动提交状态机）。
4. **实现样式与现代组件**：
   - 编写 `src/styles/app.css`（Tailwind v4 `@theme` + `oklch()` / `color-mix()` / `mask-image` + 原生 `<dialog>` 与 `@starting-style`，单石墨灰蓝深色主题）。
   - 编写 `PlatformIcon.tsx`（完整迁入 9 种平台矢量图标 + `∞`）、`CardCover.tsx`、`ProgressBar.tsx`、`GameCard.tsx`、`MasonryBoard.tsx`、`FilterToolbar.tsx`、`TopBar.tsx`、`GameDialog.tsx`、`AuthDialog.tsx`、`CommitBar.tsx`、`Toast.tsx`、`App.tsx`。
5. **配置自动化部署与文档**：
   - 编写 `.gitignore` 与 `.github/workflows/deploy.yml`（Node 24、`npm ci`、`npm run build`、`permissions: { contents: read, pages: write, id-token: write }`、`concurrency: { group: "pages", cancel-in-progress: false }`、官方 Pages Actions）。
   - 编写简洁中文 `README.md`（Pages 启用步骤 + Fine-grained PAT 单仓最小权限图文步骤 + 本地 `npm run dev` 说明）。
6. **测试与全面验收**：
   - 编写并运行 Vitest 单元测试（`npm test`）：覆盖 UTF-8 Base64、状态归类、Diff 与单条撤回、GitHub API `200/401/403/404/409` 分支。
   - 运行类型检查与生产构建：`npx tsc --noEmit && npm run build`。
   - 校验生产产物 `dist/index.html` 含严格 CSP 且无内联样式/脚本；校验 `public/data/games.json` 与 `dist/data/games.json` 的 `games` 严格为空数组 `[]`。
   - 启动 `npm run preview` 本地静态验证空态展示、默认只读态与零控制台报错。

---

## 7. 验收清单

- [ ] 技术栈为现代标准：Vite + React 19 + TypeScript (strict) + Tailwind CSS v4 + OKLCH / `color-mix` / `mask-image` / 原生 `<dialog>` / Popover API / `ResizeObserver` / `structuredClone` / `crypto.randomUUID` + Vitest + GitHub Actions Pages。
- [ ] `public/data/games.json` 严格为空（`"games": []`），无任何预填充游戏，旧原型文件已清理干净。
- [ ] 单一护眼哑光石墨灰蓝深色主题（无浅色主题与切换按钮）；新建/编辑游戏时可即时动态抓取高清横版游戏封面并供候选点选，抓不到或图片失效静默回退为默认纯色卡片；悬停仅外框高亮不放大封面。
- [ ] 全端实时同步：一端点击「提交到 GitHub」后，任意其他设备打开或切回标签页通过 GitHub Contents API + `ETag` 立刻看到最新内容（无需等待 Pages CDN 缓存过期），限流/离线异常时自动降级读静态 `./data/games.json`。
- [ ] 默认访问严格只读；真实 Fine-grained PAT 验证通过后可编辑，点击「提交到 GitHub」真实更新仓库 `public/data/games.json` 并维护最新 `sha`，`409` 冲突不丢改动。
- [ ] 视觉与交互 100% 延续已验收原型（2 行高密度卡、最短列瀑布流、9 种平台矢量图标、进行中琥珀黄 / 已补完鼠尾草绿 / 长期蓝、无下拉框统一弹窗、三重删除撤回）。
- [ ] `tsc --noEmit`、`vitest run`、`vite build` 全部通过；生产产物符合严格 CSP，零 `dangerouslySetInnerHTML`、零内联 `style`。
