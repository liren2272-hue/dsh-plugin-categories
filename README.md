# dsh-plugin-categories

给「插件」页里**自己安装的插件**自定义分类。v2.0.0 起改用新版插件页的官方扩展契约
（`ctx.pluginSections`），不再对页面做 DOM 手术，DSH 升级后面板改版也不易再失效。

## 用法

1. 打开「插件」页 →「已安装」。侧边栏分组顺序：已安装 → 内置 → **插件分类**（各分类 + 管理入口）→ 实验性。
2. 每个自定义分类是一个原生侧边栏分组：点分类下的插件直接打开它的详情页（带原生启用开关）；
   已归类的插件自动从「已安装」组移走。
3. 点「插件分类」组里的 **管理分类…**，右侧详情面板出现管理器：
   - 新建 / 改名（输入框失焦即生效）/ ↑↓ 排序 / ✕ 删除（两段确认，删后可撤销）；
   - 「插件归类」区：每个插件一行下拉框，选分类即归入，选「未分类」即移出；
     宿主列表读不到时可手输包名归类。
4. 「内置」组标题左侧有折叠箭头（新版页面只对已安装/实验性组提供原生展开收起，内置组由本插件补齐）。

## 数据存放

- 有 profile 时：`<DSH_PROFILE_DIR>/data/dsh-plugin-categories/state.json`
- 否则：`<DSH_HOME>/dsh-plugin-categories/state.json`，再退到 `~/.dsh/dsh-plugin-categories/state.json`

Client 半同时留一份 `localStorage` 副本，Host 路由不可用时界面照常可用并提示。
状态仍是 v1 schema，旧版（1.x）的 state.json 原样沿用；旧字段 `collapsed`、`collapsedGroups.extensions`
保留在文档里但不再驱动界面（新版分组有原生展开机制）。

## 实现说明

- 分类 = `ctx.pluginSections.register({ id: 'dshpc-<分类id>', order, source })`，
  snapshot 的 `ownedPackages` 认领成员包，使它们离开「已安装」组；成员条目带 `packageName`，
  页面自动解析为原生插件行（标题、图标、启用状态、点击进详情页）。
- 「插件分类」hub 分组（id `dshpc-hub`，order -1000）常驻，携带一个「管理分类…」条目；
  详情面板经 `plugins.section.detail` slot（key = hub id）渲染，管理器为闭包内 React 组件。
- 插件标题来自宿主 `pluginManager.listBundles` 的本地化 meta，监听 `plugin-manager/changed` 刷新；
  读不到时条目退回显示包名，归类面板提供手输兜底。
- 内置组折叠是唯一的 DOM 注入：`section[data-mine-group="builtin"]` 组头插一个折叠按钮，
  MutationObserver + 3s 兜底扫描，停用即移除并还原。

## v2.0.0 移除的旧功能

- **上下文推荐卡隐藏**（原 `@local/dsh-context-recom-hider`）：其目标 `.lc-recom` 卡片在新版 DSH 已不存在。
- **README 位置调整**（原 `@local/dsh-readme-below-versions`）：新版详情页把 README 放进独立「概述」选项卡，
  旧「挪到版本下方」的 flex order 手术没有对应物。

## 文件

| 文件 | 作用 |
| --- | --- |
| `index.js` | Host 半：读写 JSON、暴露 `/dsh-plugin-categories/state` |
| `client.js` | Client 半：pluginSections 分组注册、管理面板、内置组折叠 |
| `cordis.patch.yml` | bundle 补丁 |
