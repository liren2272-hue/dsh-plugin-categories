/**
 * dsh-plugin-categories — client half (version lives in package.json).
 *
 * Rewritten for the redesigned Plugins page (DSH 0.4.0+). The old half did DOM
 * surgery on a card grid that no longer exists; this half uses the page's official
 * extension contract instead:
 *
 *   - Every custom category is a native sidebar section registered through
 *     `ctx.pluginSections`, shown between the built-in and experimental groups.
 *     A category claims its packages with `ownedPackages`, so they leave the
 *     "Installed" group and appear under the category instead; selecting one opens
 *     its bundle page with the native enable switch.
 *   - A permanent "Plugin categories" hub section carries the management panel
 *     (create / rename / reorder / delete categories, file packages into a
 *     category) in the detail pane via the `plugins.section.detail` slot.
 *   - The built-in group gets a fold toggle: the new page folds the installed and
 *     experimental groups natively, but not built-in ones.
 *
 * State keeps the v1 schema (one JSON document, host route first, localStorage
 * copy second), so an existing state.json carries over unchanged. The legacy
 * per-category `collapsed` flag and `collapsedGroups.extensions` stay in the
 * schema but no longer drive the UI (native groups handle their own folding).
 *
 * Removed in v2: the "Thanks" recommendation-card hider and the README-below-
 * versions mover — both targeted DOM the redesigned page no longer renders.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-plugin-categories',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    // ----------------------------------------------------------------
    // constants
    // ----------------------------------------------------------------
    const SCHEMA_VERSION = 1
    const ROUTE = 'dsh-plugin-categories/state'
    const LS_KEY = 'dsh-plugin-categories:state'
    const MAX_NAME = 60
    const MAX_CATEGORIES = 200
    const MAX_PACKAGES_PER_CATEGORY = 2000
    const HUB_ID = 'dshpc-hub'
    const HUB_MANAGE = 'manage'
    const TOGGLE_ATTR = 'data-dshpc-builtin-toggle'
    const HANDLE_ATTR = 'data-dshpc-drag-handle'
    const DOT_ATTR = 'data-dshpc-update-dot'
    const GHOST_ATTR = 'data-dshpc-drag-ghost'
    const SCAN_INTERVAL_MS = 3000

    // ----------------------------------------------------------------
    // copy
    // ----------------------------------------------------------------
    const zh = {
      hubLabel: '插件分类',
      manageEntry: '编辑分类',
      panelTitle: '分类管理',
      categoriesHeading: '分类',
      assignHeading: '插件归类',
      namePlaceholder: '分类名称',
      add: '新建',
      empty: '还没有分类。在上方输入名称后点「新建」。',
      offline: '没有连上宿主，分类暂时存在本机浏览器里。',
      renameAria: '分类名称',
      up: '上移',
      down: '下移',
      remove: '删除分类',
      confirmDelete: '确认删除？',
      undo: (name) => '撤销删除「' + name + '」',
      count: (n) => n + ' 个',
      uncategorized: '未分类',
      assignAria: '把这个插件归进哪个分类',
      listUnavailable: '没能读到宿主插件列表，仍可在下方手动输入包名归类。',
      pkgPlaceholder: '包名',
      manualAdd: '归类',
      memberHint: '一个插件只属于一个分类；改选别的分类即自动移出原分类。',
      expandGroup: '展开这组插件',
      collapseGroup: '收起这组插件',
      iconPlaceholder: '图标',
      iconAria: '分类图标',
      showOfficial: '显示官方扩展组',
      showOfficialHint: '关闭时隐藏 @deepseek-ai 官方扩展分组',
      dragHandleAria: '拖动排序',
      updateAria: '有可用更新',
      dropHint: '松开以放置',
    }
    const en = {
      hubLabel: 'Plugin categories',
      manageEntry: 'Edit categories',
      panelTitle: 'Category management',
      categoriesHeading: 'Categories',
      assignHeading: 'Plugin filing',
      namePlaceholder: 'Category name',
      add: 'Create',
      empty: 'No categories yet. Type a name above and press Create.',
      offline: 'Host unreachable; categories are kept in this browser for now.',
      renameAria: 'Category name',
      up: 'Move up',
      down: 'Move down',
      remove: 'Delete category',
      confirmDelete: 'Confirm delete?',
      undo: (name) => 'Undo deleting “' + name + '”',
      count: (n) => String(n),
      uncategorized: 'Uncategorized',
      assignAria: 'File this plugin under a category',
      listUnavailable: 'Could not read the host plugin list. You can still enter a package name manually below.',
      pkgPlaceholder: 'Package name',
      manualAdd: 'File',
      memberHint: 'A plugin lives in exactly one category; filing it elsewhere moves it.',
      expandGroup: 'Expand this group',
      collapseGroup: 'Collapse this group',
      iconPlaceholder: 'Icon',
      iconAria: 'Category icon',
      showOfficial: 'Show official extensions group',
      showOfficialHint: 'Keeps the official @deepseek-ai extensions group hidden when off',
      dragHandleAria: 'Drag to reorder',
      updateAria: 'Update available',
      dropHint: 'Release to drop',
    }
    const langAttr = String(document.documentElement.getAttribute('lang') ?? navigator.language ?? 'zh')
    const t = /^en/iu.test(langAttr) ? en : zh

    // ----------------------------------------------------------------
    // schema helpers (v1 document, unchanged on disk)
    // ----------------------------------------------------------------
    function clampName(value) {
      if (typeof value !== 'string') return ''
      return value.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME)
    }

    let idSeq = 0
    function makeId() {
      idSeq += 1
      return 'c' + Date.now().toString(36) + idSeq.toString(36) + Math.random().toString(36).slice(2, 6)
    }

    function emptyState() {
      return {
        version: SCHEMA_VERSION,
        categories: [],
        uncategorizedCollapsed: false,
        showOfficialGroups: false,
        collapsedGroups: {},
        groupOrder: [],
        filedFold: {},
      }
    }

    function normalize(raw) {
      const out = emptyState()
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out
      if (raw.version !== SCHEMA_VERSION) return out
      if (raw.uncategorizedCollapsed === true) out.uncategorizedCollapsed = true
      if (raw.showOfficialGroups === true) out.showOfficialGroups = true
      if (raw.collapsedGroups !== null && typeof raw.collapsedGroups === 'object' && !Array.isArray(raw.collapsedGroups)) {
        const foldMap = { basic: 'builtin', extensions: 'experimental' }
        for (const [key, value] of Object.entries(raw.collapsedGroups)) {
          if (value !== true || key === '') continue
          out.collapsedGroups[foldMap[key] ?? key] = true
        }
      }
      if (raw.filedFold !== null && typeof raw.filedFold === 'object' && !Array.isArray(raw.filedFold)) {
        for (const [key, value] of Object.entries(raw.filedFold)) {
          if (value !== true || key === '') continue
          if (Object.keys(out.filedFold).length >= 64) break
          out.filedFold[key] = true
        }
      }
      if (Array.isArray(raw.groupOrder)) {
        const seenGroups = new Set()
        for (const value of raw.groupOrder) {
          if (typeof value !== 'string' || value === '' || seenGroups.has(value)) continue
          if (out.groupOrder.length >= 64) break
          seenGroups.add(value)
          out.groupOrder.push(value)
        }
      }
      const list = Array.isArray(raw.categories) ? raw.categories : []
      const usedIds = new Set()
      for (const entry of list) {
        if (out.categories.length >= MAX_CATEGORIES) break
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
        const name = clampName(entry.name)
        if (name === '') continue
        let id = typeof entry.id === 'string' && entry.id !== '' && entry.id !== 'hub' && !entry.id.startsWith('dshpc-') ? entry.id : makeId()
        if (usedIds.has(id)) id = makeId()
        usedIds.add(id)
        const packages = []
        for (const value of Array.isArray(entry.packages) ? entry.packages : []) {
          if (packages.length >= MAX_PACKAGES_PER_CATEGORY) break
          if (typeof value !== 'string' || value === '' || packages.includes(value)) continue
          packages.push(value)
        }
        const icon = typeof entry.icon === 'string' ? Array.from(entry.icon).slice(0, 8).join('') : ''
        out.categories.push({ id, name, icon, collapsed: entry.collapsed === true, packages })
      }
      const claimed = new Set()
      for (const category of out.categories) {
        category.packages = category.packages.filter((name) => {
          const duplicate = claimed.has(name)
          claimed.add(name)
          return !duplicate && name.indexOf('@deepseek-ai/') !== 0
        })
      }
      return out
    }

    // ----------------------------------------------------------------
    // transport: host route first, browser copy second
    // ----------------------------------------------------------------
    function endpoint() {
      const base = new URL(document.baseURI)
      base.search = ''
      base.hash = ''
      if (!base.pathname.endsWith('/')) base.pathname += '/'
      return new URL(ROUTE, base).href
    }

    async function fetchState() {
      const response = await fetch(endpoint(), {
        headers: { accept: 'application/json' },
        cache: 'no-store',
        credentials: 'same-origin',
      })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const payload = await response.json()
      if (payload === null || payload.ok !== true) throw new Error('bad reply')
      return normalize(payload.state)
    }

    async function pushState(next) {
      const response = await fetch(endpoint(), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ state: next }),
        cache: 'no-store',
        credentials: 'same-origin',
      })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const payload = await response.json()
      if (payload === null || payload.ok !== true) throw new Error('bad reply')
      return payload.state === undefined ? next : normalize(payload.state)
    }

    function loadLocal() {
      try {
        const raw = localStorage.getItem(LS_KEY)
        if (raw === null || raw === '') return null
        return normalize(JSON.parse(raw))
      } catch {
        return null
      }
    }

    function saveLocal(next) {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(next))
      } catch {
        /* quota or private mode: the host copy still exists */
      }
    }

    // ----------------------------------------------------------------
    // mutable module state
    // ----------------------------------------------------------------
    let state = emptyState()
    let loaded = false
    let offline = false
    let disposed = false
    let saveTimer = null
    let undo = null
    /** package name -> display title, from the host bundle listing. */
    let titles = new Map()
    /** Host bundle listing for the filing panel: [{ name, title }]. */
    let bundleList = []
    /** package names whose host catalog offers a newer version. */
    let updateNames = new Set()
    let listReady = false
    let secScope = null
    let secHandle = null
    let remScope = null
    let sectionDisposers = []
    let hubDetailDispose = null
    let unbindChanges = null
    let builtinObserver = null
    let builtinTimer = null
    let builtinScanQueued = false
    let builtinClickUnbind
    let dragPointerUnbind = null
    /** Re-render hook of the open management panel, if any. */
    let panelBump = null

    function warn(message, error) {
      const detail = error instanceof Error ? error.message : String(error ?? '')
      try {
        console.warn('[dsh-plugin-categories] ' + message + (detail === '' ? '' : ': ' + detail))
      } catch {
        /* console is best-effort */
      }
    }

    function forcePanel() {
      if (panelBump !== null) panelBump()
    }

    async function load() {
      try {
        state = await fetchState()
        offline = false
      } catch (error) {
        state = loadLocal() ?? emptyState()
        offline = true
        warn('state route unavailable, using the browser copy', error)
      }
      loaded = true
      rebuildSections()
      applyGroupFolds()
      forcePanel()
    }

    function persist() {
      saveLocal(state)
      if (saveTimer !== null) return
      saveTimer = setTimeout(async () => {
        saveTimer = null
        if (disposed || offline) return
        try {
          await pushState(state)
        } catch (error) {
          offline = true
          warn('could not save to the host, keeping the browser copy', error)
          forcePanel()
        }
      }, 180)
    }

    function commit(next) {
      state = normalize(next)
      persist()
      rebuildSections()
      applyGroupFolds()
      forcePanel()
    }

    // ----------------------------------------------------------------
    // section observables + workspace sections
    // ----------------------------------------------------------------
    function makeObservable(snapshot) {
      const listeners = new Set()
      let cached = snapshot
      return {
        getSnapshot() { return cached },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set(next) {
          cached = next
          for (const listener of [...listeners]) listener()
        },
      }
    }

    function titleOf(pkg) {
      return titles.get(pkg) ?? pkg
    }

    const PENCIL_ICON = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#4f8ef7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 18l-4 1 1-4Z"/></svg>')

    function hubSnapshot() {
      return {
        label: t.hubLabel,
        entries: [{ id: HUB_MANAGE, label: t.manageEntry, iconSrc: PENCIL_ICON }],
      }
    }

    function categorySnapshot(category) {
      return {
        label: category.icon === undefined || category.icon === '' ? category.name : category.icon + ' ' + category.name,
        entries: category.packages.map((name) => ({
          id: name,
          label: titleOf(name),
          packageName: name,
        })),
        ownedPackages: category.packages.slice(),
      }
    }

    function teardownSections() {
      for (const dispose of sectionDisposers) {
        try { dispose() } catch { /* already gone */ }
      }
      sectionDisposers = []
    }

    function rebuildSections() {
      if (disposed || secScope === null) return
      teardownSections()
      try {
        sectionDisposers.push(secScope.pluginSections.register({
          id: HUB_ID,
          order: -1000,
          source: makeObservable(hubSnapshot()),
        }))
        state.categories.forEach((category, index) => {
          sectionDisposers.push(secScope.pluginSections.register({
            id: 'dshpc-' + category.id,
            order: index,
            source: makeObservable(categorySnapshot(category)),
          }))
        })
      } catch (error) {
        warn('could not register workspace sections', error)
      }
    }

    // ----------------------------------------------------------------
    // mutations (shared by the management panel)
    // ----------------------------------------------------------------
    function categoryOf(id) {
      return state.categories.find((entry) => entry.id === id) ?? null
    }

    function categoryIdOf(packageName) {
      for (const category of state.categories) {
        if (category.packages.includes(packageName)) return category.id
      }
      return null
    }

    function setIcon(categoryId, rawIcon) {
      const icon = Array.from(String(rawIcon ?? '')).slice(0, 8).join('')
      const current = categoryOf(categoryId)
      if (current === null || (current.icon ?? '') === icon) return
      commit({
        ...state,
        categories: state.categories.map((entry) => (entry.id === categoryId ? { ...entry, icon } : entry)),
      })
    }

    function addCategory(rawName, rawIcon) {
      const name = clampName(rawName)
      if (name === '') return null
      const icon = Array.from(String(rawIcon ?? '')).slice(0, 8).join('')
      const category = { id: makeId(), name, icon, collapsed: false, packages: [] }
      commit({ ...state, categories: [...state.categories, category] })
      return category
    }

    function renameCategory(id, rawName) {
      const name = clampName(rawName)
      const current = categoryOf(id)
      if (current === null || name === '' || current.name === name) return
      commit({
        ...state,
        categories: state.categories.map((entry) => (entry.id === id ? { ...entry, name } : entry)),
      })
    }

    function deleteCategory(id) {
      const index = state.categories.findIndex((entry) => entry.id === id)
      if (index < 0) return
      undo = { category: state.categories[index], index }
      commit({ ...state, categories: state.categories.filter((entry) => entry.id !== id) })
    }

    function restoreDeleted() {
      if (undo === null) return
      const list = state.categories.slice()
      list.splice(Math.min(undo.index, list.length), 0, undo.category)
      undo = null
      commit({ ...state, categories: list })
    }

    function visibleGroupOrder() {
      const present = []
      for (const section of Array.from(document.querySelectorAll('section[data-mine-group]'))) {
        const key = section.getAttribute('data-mine-group')
        if (key !== null && key !== '' && !present.includes(key)) present.push(key)
      }
      const order = state.groupOrder.filter((key) => present.includes(key))
      for (const key of present) if (!order.includes(key)) order.push(key)
      return order
    }

    function commitWithGroupOrder(nextOrder) {
      const order = nextOrder.slice()
      const byKey = new Map(state.categories.map((category) => ['dshpc-' + category.id, category]))
      const categories = []
      for (const key of order) {
        const category = byKey.get(key)
        if (category !== undefined) categories.push(category)
      }
      for (const category of state.categories) {
        if (!order.includes('dshpc-' + category.id)) categories.push(category)
      }
      commit({ ...state, groupOrder: order, categories })
    }

    function moveCategory(id, direction) {
      const index = state.categories.findIndex((entry) => entry.id === id)
      if (index < 0) return
      const key = 'dshpc-' + id
      const order = visibleGroupOrder()
      const at = order.indexOf(key)
      if (at < 0) return
      let step = at + direction
      while (step >= 0 && step < order.length && !order[step].startsWith('dshpc-')) step += direction
      if (step < 0 || step >= order.length || step === at) return
      const next = order.slice()
      const swap = next[step]
      next[step] = next[at]
      next[at] = swap
      commitWithGroupOrder(next)
    }

    function assignPackage(packageName, categoryId) {
      const name = String(packageName ?? '').trim()
      if (name === '') return
      const list = state.categories.map((category) => ({
        ...category,
        packages: category.packages.filter((entry) => entry !== name),
      }))
      if (categoryId !== null && categoryId !== '') {
        const target = list.find((category) => category.id === categoryId)
        if (target !== undefined && !target.packages.includes(name)) target.packages.push(name)
      }
      commit({ ...state, categories: list })
    }

    // ----------------------------------------------------------------
    // built-in group fold toggle (the one group the page does not fold natively)
    // ----------------------------------------------------------------
    function builtinSection() {
      return document.querySelector('section[data-mine-group="builtin"]')
    }

    function builtinHeader(section) {
      const first = section.firstElementChild
      return first !== null && first.tagName === 'DIV' ? first : null
    }

    function builtinEntries(section) {
      const byClass = section.querySelector('[class*="entries"]')
      if (byClass !== null) return byClass
      const kids = Array.from(section.children).filter((node) => node.tagName === 'DIV')
      return kids.length > 1 ? kids[1] : null
    }

    // ---------------------------------------------------
    // pointer drag: category reorder (group header handle) and
    // plugin filing (drop an entry row onto another group)
    // ---------------------------------------------------
    let dragState = null

    function buildDragGhost(drag) {
      const ghost = document.createElement('div')
      ghost.setAttribute(GHOST_ATTR, 'true')
      const label = drag.kind === 'group'
        ? (drag.handle?.parentElement?.querySelector('h2')?.textContent ?? drag.groupKey ?? '')
        : titleOf(drag.pkg)
      ghost.textContent = label
      ghost.style.cssText = 'position:fixed;z-index:9999;pointer-events:none;padding:4px 10px;border-radius:6px;background:color-mix(in srgb, currentColor 12%, transparent);border:0.5px solid color-mix(in srgb, currentColor 35%, transparent);font-size:12px;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'
      document.body.appendChild(ghost)
      return ghost
    }

    function clearDropHighlight() {
      for (const node of Array.from(document.querySelectorAll('section[data-mine-group][data-dshpc-drop="true"]'))) {
        node.removeAttribute('data-dshpc-drop')
        node.style.removeProperty('outline')
      }
    }

    function dropTargetAt(clientX, clientY) {
      const el = document.elementFromPoint(clientX, clientY)
      if (el === null || typeof el.closest !== 'function') return null
      const section = el.closest('section[data-mine-group]')
      return section === null ? null : section.getAttribute('data-mine-group')
    }

    function moveGroupTo(sourceKey, targetKey) {
      if (targetKey === null || targetKey === '' || sourceKey === null || sourceKey === '' || sourceKey === targetKey) return
      const order = visibleGroupOrder()
      const from = order.indexOf(sourceKey)
      const to = order.indexOf(targetKey)
      if (from < 0 || to < 0) return
      const next = order.slice()
      next.splice(from, 1)
      next.splice(to, 0, sourceKey)
      commitWithGroupOrder(next)
    }

    function finishDrag(drag) {
      const target = dropTargetAt(drag.lastX ?? drag.startX, drag.lastY ?? drag.startY)
      if (drag.kind === 'group') {
        moveGroupTo(drag.groupKey, target)
      } else if (target !== null) {
        if (target.startsWith('dshpc-') && target !== HUB_ID) assignPackage(drag.pkg, target.slice('dshpc-'.length))
        else if (target === 'installed' || target === 'builtin' || target === 'experimental') assignPackage(drag.pkg, null)
      }
      const swallow = (clickEvent) => {
        clickEvent.stopPropagation()
        clickEvent.preventDefault()
        document.removeEventListener('click', swallow, true)
      }
      document.addEventListener('click', swallow, true)
    }

    function onDragPointerDown(event) {
      if (disposed || dragState !== null || event.button !== 0) return
      const target = event.target
      if (!(target instanceof Element) || typeof target.closest !== 'function') return
      const handle = target.closest('[' + HANDLE_ATTR + ']')
      const row = handle === null ? target.closest('[data-plugin-package]') : null
      const section = target.closest('section[data-mine-group]')
      const fromGroup = section === null ? null : section.getAttribute('data-mine-group')
      const drag = {
        kind: handle !== null ? 'group' : 'entry',
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        active: false,
        ghost: null,
        handle,
        row,
        groupKey: null,
        pkg: null,
      }
      if (drag.kind === 'group') {
        if (fromGroup === null || fromGroup === '') return
        drag.groupKey = fromGroup
      } else {
        if (row === null) return
        drag.pkg = row.getAttribute('data-plugin-package')
        if (drag.pkg === null || drag.pkg === '') return
      }
      dragState = drag
      const move = (moveEvent) => {
        if (dragState !== drag) return
        drag.lastX = moveEvent.clientX
        drag.lastY = moveEvent.clientY
        if (!drag.active) {
          const dx = moveEvent.clientX - drag.startX
          const dy = moveEvent.clientY - drag.startY
          if (dx * dx + dy * dy < 36) return
          drag.active = true
          drag.ghost = buildDragGhost(drag)
          document.body.style.cursor = 'grabbing'
        }
        if (drag.ghost !== null) {
          drag.ghost.style.left = String(moveEvent.clientX + 12) + 'px'
          drag.ghost.style.top = String(moveEvent.clientY + 12) + 'px'
        }
        clearDropHighlight()
        const groupId = dropTargetAt(moveEvent.clientX, moveEvent.clientY)
        if (groupId !== null) {
          const el = document.querySelector('section[data-mine-group="' + CSS.escape(groupId) + '"]')
          if (el !== null) {
            el.setAttribute('data-dshpc-drop', 'true')
            el.style.setProperty('outline', '1.5px dashed color-mix(in srgb, currentColor 45%, transparent)', 'important')
          }
        }
        moveEvent.preventDefault()
      }
      const up = () => {
        if (dragState !== drag) return
        document.removeEventListener('pointermove', move)
        document.removeEventListener('pointerup', up)
        document.removeEventListener('pointercancel', up)
        if (drag.ghost !== null) { drag.ghost.remove(); drag.ghost = null }
        document.body.style.removeProperty('cursor')
        clearDropHighlight()
        dragState = null
        if (drag.active) finishDrag(drag)
      }
      document.addEventListener('pointermove', move)
      document.addEventListener('pointerup', up)
      document.addEventListener('pointercancel', up)
    }

    function groupCollapsed(groupId) {
      const legacy = { basic: 'builtin', extensions: 'experimental' }
      return state.collapsedGroups[legacy[groupId] ?? groupId] === true
    }

    function groupHeader(section) {
      const first = section.firstElementChild
      return first !== null && first.tagName === 'DIV' ? first : null
    }

    function groupEntries(section) {
      const byClass = section.querySelector('[class*="entries"]')
      if (byClass !== null) return byClass
      const kids = Array.from(section.children).filter((node) => node.tagName === 'DIV')
      return kids.length > 1 ? kids[1] : null
    }

    function applyOfficialVisibility() {
      if (typeof document === 'undefined') return
      const style = document.getElementById('dshpc-hide-official-style')
      if (state.showOfficialGroups !== true) {
        if (style === null) {
          const node = document.createElement('style')
          node.id = 'dshpc-hide-official-style'
          node.textContent = 'section[data-mine-group="experimental"] { display: none !important; }'
          document.head.appendChild(node)
        }
      } else if (style !== null) {
        style.remove()
      }
    }

    function applyExpandHide() {
      const style = document.getElementById('dshpc-hide-expand-style')
      if (style === null) {
        const node = document.createElement('style')
        node.id = 'dshpc-hide-expand-style'
        node.textContent = 'section[data-mine-group] > button { display: none !important; } section[data-mine-group="' + HUB_ID + '"] > div:first-child { display: none !important; }'
        document.head.appendChild(node)
      }
    }

    function applyHubEditEntry() {
      const section = document.querySelector('section[data-mine-group="' + HUB_ID + '"]')
      if (section === null) return
      const button = Array.from(section.querySelectorAll('button')).find((node) => {
        const text = (node.textContent || '') + (node.getAttribute('aria-label') || '')
        return text.includes('编辑分类') || text.includes('Edit categories') || text.includes('管理分类') || text.includes('Manage categories')
      })
      if (button === undefined || button.dataset.dshpcEdit === '1') return
      button.dataset.dshpcEdit = '1'
      button.style.borderRadius = '10px'
      button.style.border = '1px solid color-mix(in srgb, #4f8ef7 55%, transparent)'
      button.style.background = 'color-mix(in srgb, #4f8ef7 10%, transparent)'
      button.style.padding = '5px 10px'
    }

    function applyGroupFolds() {
      if (disposed || typeof document === 'undefined') return
      applyOfficialVisibility()
      applyExpandHide()
      applyGroupOrder()
      applyHubEditEntry()
      for (const section of Array.from(document.querySelectorAll('section[data-mine-group]'))) {
        const groupId = section.getAttribute('data-mine-group')
        if (groupId === null || groupId === '') continue
        const header = groupHeader(section)
        const entries = groupEntries(section)
        if (header === null || entries === null) continue
        const heading = header.querySelector('h2')
        if (heading !== null && heading.style.marginLeft !== 'auto') heading.style.marginLeft = 'auto'
        if (groupId === HUB_ID) continue
        let button = header.querySelector('[' + TOGGLE_ATTR + ']')
        if (button === null) {
          button = document.createElement('button')
          button.setAttribute(TOGGLE_ATTR, 'true')
          button.type = 'button'
          button.style.cssText = 'background:none;border:0;cursor:pointer;padding:2px 6px;margin-right:2px;color:inherit;font:inherit;line-height:1;flex:none'
          header.insertBefore(button, header.firstChild)
        }
        const collapsed = groupCollapsed(groupId)
        button.textContent = collapsed ? '▸' : '▾'
        button.title = collapsed ? t.expandGroup : t.collapseGroup
        button.setAttribute('aria-label', button.title)
        button.setAttribute('aria-expanded', String(!collapsed))
        if (collapsed) {
          if (entries.style.display !== 'none') entries.style.setProperty('display', 'none')
        } else if (entries.style.display === 'none') {
          entries.style.removeProperty('display')
        }
        if (header.firstElementChild !== button) header.insertBefore(button, header.firstChild)
        const stale = header.querySelector('[' + HANDLE_ATTR + ']')
        if (stale === null) {
          const handle = document.createElement('span')
          handle.setAttribute(HANDLE_ATTR, 'true')
          handle.textContent = '⠿'
          handle.title = t.dragHandleAria
          handle.setAttribute('aria-label', t.dragHandleAria)
          handle.style.cssText = 'cursor:grab;margin-right:2px;opacity:0.55;font-size:12px;user-select:none;touch-action:none'
          header.insertBefore(handle, button.nextSibling)
        } else if (stale.previousSibling !== button) {
          header.insertBefore(stale, button.nextSibling)
        }
        if (groupId.startsWith('dshpc-')) {
          const category = state.categories.find((entry) => 'dshpc-' + entry.id === groupId)
          const hasUpdate = category !== undefined && category.packages.some((name) => updateNames.has(name))
          let dot = header.querySelector('[' + DOT_ATTR + ']')
          if (hasUpdate === true && dot === null) {
            dot = document.createElement('span')
            dot.setAttribute(DOT_ATTR, 'true')
            dot.setAttribute('aria-label', t.updateAria)
            dot.style.cssText = 'margin-left:auto;flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-business-primary, #4f8ef7)'
            if (heading !== null) header.insertBefore(dot, heading)
            else header.appendChild(dot)
          } else if (hasUpdate !== true && dot !== null) {
            dot.remove()
          }
          if (heading !== null) heading.style.marginLeft = hasUpdate === true ? '0' : 'auto'
        }
      }
    }

    function applyGroupOrder() {
      const sections = Array.from(document.querySelectorAll('section[data-mine-group]'))
      if (sections.length < 2 || state.groupOrder.length === 0) return
      const parent = sections[0].parentElement
      if (parent === null || typeof parent.insertBefore !== 'function') return
      const rank = (section) => {
        const at = state.groupOrder.indexOf(section.getAttribute('data-mine-group'))
        return at < 0 ? Number.MAX_SAFE_INTEGER : at
      }
      const sorted = sections.slice().sort((a, b) => rank(a) - rank(b))
      if (sorted.every((section, index) => section === sections[index])) return
      let marker = null
      for (const node of Array.from(parent.childNodes)) {
        if (node.nodeType === 8 && node.data === 'dshpc-group-order') { marker = node; break }
      }
      if (marker === null) {
        const kids = Array.from(parent.children)
        const firstIdx = kids.findIndex((kid) => kid instanceof Element && kid.matches('section[data-mine-group]'))
        if (firstIdx < 0) return
        marker = document.createComment('dshpc-group-order')
        parent.insertBefore(marker, kids[firstIdx])
      }
      for (const section of sections) section.remove()
      for (const section of sorted) parent.insertBefore(section, marker)
    }

    function scheduleBuiltinScan() {
      if (disposed || builtinScanQueued) return
      builtinScanQueued = true
      const run = () => {
        builtinScanQueued = false
        try { applyGroupFolds() } catch { /* page not ready yet */ }
      }
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run)
      else setTimeout(run, 0)
    }

    function stripBuiltin() {
      for (const node of Array.from(document.querySelectorAll('[' + TOGGLE_ATTR + ']'))) node.remove()
      for (const node of Array.from(document.querySelectorAll('[' + HANDLE_ATTR + ']'))) node.remove()
      for (const node of Array.from(document.querySelectorAll('[' + DOT_ATTR + ']'))) node.remove()
      for (const node of Array.from(document.querySelectorAll('[' + GHOST_ATTR + ']'))) node.remove()
      const expandStyle = document.getElementById('dshpc-hide-expand-style')
      if (expandStyle !== null) expandStyle.remove()
      const style = document.getElementById('dshpc-hide-official-style')
      if (style !== null) style.remove()
      for (const section of Array.from(document.querySelectorAll('section[data-mine-group]'))) {
        const entries = groupEntries(section)
        if (entries !== null && entries.style.display === 'none') entries.style.removeProperty('display')
      }
    }

    // ----------------------------------------------------------------
    // host bundle listing: display titles + the filing panel's rows
    // ----------------------------------------------------------------
    function currentLang() {
      const attr = String(document.documentElement.getAttribute('lang') ?? '')
      if (attr !== '') return attr.slice(0, 2).toLowerCase()
      return String(navigator.language ?? 'zh').slice(0, 2).toLowerCase()
    }

    function localizedText(value, fallback) {
      if (typeof value === 'string') return value === '' ? fallback : value
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        const lang = currentLang()
        for (const key of [lang, 'en']) {
          const v = value[key]
          if (typeof v === 'string' && v !== '') return v
        }
        for (const v of Object.values(value)) {
          if (typeof v === 'string' && v !== '') return v
        }
      }
      return fallback
    }

    function bundleHasUpdate(bundle) {
      const target = bundle.installTarget
      if (bundle.installed !== true || bundle.removable !== true) return false
      if (bundle.availability === 'installation' || target === undefined || target === null) return false
      if (bundle.version !== target.version) return true
      const spec = typeof target.spec === 'string' ? target.spec : ''
      const source = typeof bundle.source === 'string' ? bundle.source : ''
      return (spec.startsWith('link:') || source.startsWith('link:')) && source !== spec
    }

    async function refreshUpdates(scope, entries) {
      const jobs = []
      for (const entry of entries) {
        if (entry.kind !== 'registry') continue
        jobs.push((async () => {
          try {
            const answer = await scope.remote.pluginManager.listVersions(entry.name, {})
            if (disposed || answer === null || answer.ok !== true) return
            const list = answer.value
            if (list === null || list.status !== 'listed' || !Array.isArray(list.versions)) return
            // Mirror the host's updateCandidate: an installable, non-deprecated, non-prerelease version newer than the installed one.
            const newer = list.versions.some((version) => version !== null && version.bundle && version.incompatible === undefined && version.deprecated === undefined && version.prerelease !== true)
            if (newer === true) entry.update = true
          } catch {
            // One package's registry lookup must not abort the rest.
          }
        })())
      }
      for (let i = 0; i < jobs.length; i += 8) {
        await Promise.all(jobs.slice(i, i + 8))
        if (disposed) return
      }
      if (disposed) return
      updateNames = new Set(bundleList.filter((e) => e.update === true).map((e) => e.name))
      rebuildSections()
      forcePanel()
    }

    async function refreshBundles(scope) {
      try {
        const answer = await scope.remote.pluginManager.listBundles({})
        if (disposed || answer === null || answer.ok !== true) return
        const next = []
        const nextTitles = new Map()
        for (const bundle of answer.value ?? []) {
          if (bundle === null || typeof bundle !== 'object') continue
          if (bundle.official === true) continue
          const name = typeof bundle.name === 'string' ? bundle.name : ''
          if (name === '' || name.indexOf('@deepseek-ai/') === 0) continue
          const title = localizedText(bundle.meta && bundle.meta.title, name)
          next.push({ name, title, update: bundleHasUpdate(bundle), kind: bundle.update === 'registry' ? 'registry' : '' })
          nextTitles.set(name, title)
        }
        next.sort((a, b) => a.title.localeCompare(b.title))
        bundleList = next
        updateNames = new Set(next.filter((entry) => entry.update === true).map((entry) => entry.name))
        void refreshUpdates(scope, next)
        titles = nextTitles
        listReady = true
        rebuildSections()
        forcePanel()
      } catch {
        // The panel keeps its manual-entry fallback.
      }
      try {
        if (unbindChanges === null) {
          unbindChanges = scope.remote.$on('plugin-manager/changed', () => { void refreshBundles(scope) })
        }
      } catch {
        /* the change event is an optional refresh trigger */
      }
    }

    // ----------------------------------------------------------------
    // management panel (rendered in the hub section's detail pane)
    // ----------------------------------------------------------------
    const panelStyle = { display: 'flex', flexDirection: 'column', gap: '8px', padding: '16px', maxWidth: '760px' }
    const headingStyle = { margin: '0 0 4px', fontSize: '16px', fontWeight: 600 }
    const subHeadingStyle = { margin: '10px 0 2px', fontSize: '13px', opacity: 0.75 }
    const rowStyle = { display: 'flex', alignItems: 'center', gap: '6px' }
    const inputStyle = { flex: '1 1 auto', minWidth: '120px', padding: '4px 8px', font: 'inherit', borderRadius: '6px', border: '0.5px solid color-mix(in srgb, currentColor 25%, transparent)', background: 'transparent', color: 'inherit' }
    const buttonStyle = { flex: 'none', padding: '4px 10px', font: 'inherit', borderRadius: '6px', border: '0.5px solid color-mix(in srgb, currentColor 25%, transparent)', background: 'transparent', color: 'inherit', cursor: 'pointer' }
    const miniStyle = { ...buttonStyle, padding: '4px 7px' }
    const dangerStyle = { ...buttonStyle, color: '#d64545', border: '0.5px solid color-mix(in srgb, #d64545 55%, transparent)' }
    const countStyle = { flex: 'none', fontSize: '12px', opacity: 0.7, minWidth: '40px', textAlign: 'right' }
    const labelStyle = { flex: '1 1 auto', minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
    const selectStyle = { flex: 'none', maxWidth: '180px', padding: '4px 6px', font: 'inherit', borderRadius: '6px', border: '0.5px solid color-mix(in srgb, currentColor 25%, transparent)', background: 'transparent', color: 'inherit' }
    const hintStyle = { margin: '0', fontSize: '12px', opacity: 0.7 }

    function categoryOptions() {
      return state.categories.map((category) => h('option', { key: category.id, value: category.id }, category.name))
    }

    function HubDetail() {
      const [, force] = React.useReducer((value) => value + 1, 0)
      const [draft, setDraft] = React.useState('')
      const [draftIcon, setDraftIcon] = React.useState('')
      const [manual, setManual] = React.useState('')
      const [manualCat, setManualCat] = React.useState('')
      const [pendingDelete, setPendingDelete] = React.useState(null)
      const [filedFold, setFiledFold] = React.useState(() => (state.filedFold !== undefined && state.filedFold !== null ? { ...state.filedFold } : {}))
      React.useEffect(() => { panelBump = force })

      const categories = state.categories
      const createRow = h('div', { key: 'new', style: rowStyle },
        h('input', {
          value: draft,
          placeholder: t.namePlaceholder,
          'aria-label': t.namePlaceholder,
          style: inputStyle,
          onChange: (event) => setDraft(event.target.value),
          onKeyDown: (event) => {
            if (event.key === 'Enter' && addCategory(draft, draftIcon) !== null) { setDraft(''); setDraftIcon('') }
          },
        }),
        h('input', {
          value: draftIcon,
          placeholder: t.iconPlaceholder,
          'aria-label': t.iconAria,
          maxLength: 8,
          style: { ...inputStyle, flex: '0 0 64px', minWidth: '48px', textAlign: 'center' },
          onChange: (event) => setDraftIcon(event.target.value),
        }),
        h('button', {
          type: 'button',
          style: buttonStyle,
          onClick: () => { if (addCategory(draft, draftIcon) !== null) { setDraft(''); setDraftIcon('') } },
        }, t.add),
      )

      const categoryRows = [createRow]
      if (categories.length === 0) {
        categoryRows.push(h('p', { key: 'empty', style: hintStyle }, t.empty))
      }
      categories.forEach((category, index) => {
        categoryRows.push(h('div', { key: category.id, style: rowStyle },
          h('input', {
            defaultValue: category.name,
            'aria-label': t.renameAria,
            style: inputStyle,
            onBlur: (event) => renameCategory(category.id, event.target.value),
            onKeyDown: (event) => { if (event.key === 'Enter') event.target.blur() },
          }),
          h('input', {
            defaultValue: category.icon ?? '',
            'aria-label': t.iconAria,
            placeholder: t.iconPlaceholder,
            maxLength: 8,
            style: { ...inputStyle, flex: '0 0 64px', minWidth: '48px', textAlign: 'center' },
            onChange: (event) => setIcon(category.id, event.target.value),
          }),
          h('span', { style: countStyle }, t.count(category.packages.length)),
          h('button', {
            type: 'button',
            disabled: index === 0,
            'aria-label': t.up,
            style: miniStyle,
            onClick: () => moveCategory(category.id, -1),
          }, '↑'),
          h('button', {
            type: 'button',
            disabled: index === categories.length - 1,
            'aria-label': t.down,
            style: miniStyle,
            onClick: () => moveCategory(category.id, 1),
          }, '↓'),
          pendingDelete === category.id
            ? h('button', {
              type: 'button',
              style: dangerStyle,
              onClick: () => { deleteCategory(category.id); setPendingDelete(null) },
            }, t.confirmDelete)
            : h('button', {
              type: 'button',
              'aria-label': t.remove,
              style: miniStyle,
              onClick: () => setPendingDelete(category.id),
            }, '✕'),
        ))
      })
      if (undo !== null) {
        categoryRows.push(h('div', { key: 'undo', style: rowStyle },
          h('button', { type: 'button', style: buttonStyle, onClick: restoreDeleted }, t.undo(undo.category.name)),
        ))
      }

      const filingRows = []
      if (!listReady) {
        filingRows.push(h('p', { key: 'listHint', style: hintStyle }, t.listUnavailable))
      }
      const bundleRow = (bundle, indent) => h('div', { key: bundle.name, style: indent ? { ...rowStyle, paddingLeft: '20px' } : rowStyle },
        h('span', { style: labelStyle, title: bundle.name }, bundle.title),
        h('select', {
          value: categoryIdOf(bundle.name) ?? '',
          'aria-label': t.assignAria,
          style: selectStyle,
          onChange: (event) => assignPackage(bundle.name, event.target.value === '' ? null : event.target.value),
        },
          h('option', { value: '' }, t.uncategorized),
          ...categoryOptions(),
        ),
      )
      const filed = new Map(state.categories.map((category) => [category.id, []]))
      const unfiled = []
      for (const bundle of bundleList) {
        const current = categoryIdOf(bundle.name)
        const bucket = current !== null && filed.has(current) ? filed.get(current) : unfiled
        bucket.push(bundle)
      }
      const toggleFiledFold = (key) => setFiledFold((prev) => {
        const next = { ...prev, [key]: prev[key] !== true }
        state = { ...state, filedFold: next }
        saveLocal(state)
        persist()
        return next
      })
      const dotStyle = { flex: 'none', width: '6px', height: '6px', borderRadius: '50%', background: 'var(--dsw-alias-state-business-primary, #4f8ef7)' }
      const groupHeaderRow = (key, name, members, updates) => h('div', { key: 'h-' + key, style: rowStyle },
        h('button', {
          type: 'button',
          'aria-label': t.expandGroup,
          style: { ...miniStyle, border: '0', background: 'transparent', padding: '2px 4px' },
          onClick: () => toggleFiledFold(key),
        }, filedFold[key] === true ? '▸' : '▾'),
        updates === true ? h('span', { style: dotStyle, 'aria-label': t.updateAria }) : null,
        h('span', { style: { ...labelStyle, fontWeight: 600 } }, name),
        h('span', { style: countStyle }, t.count(members.length)),
      )
      for (const category of state.categories) {
        filingRows.push(groupHeaderRow(category.id, category.icon === undefined || category.icon === '' ? category.name : category.icon + ' ' + category.name, filed.get(category.id), filed.get(category.id).some((bundle) => bundle.update === true)))
        if (filedFold[category.id] !== true) {
          for (const bundle of filed.get(category.id)) filingRows.push(bundleRow(bundle, true))
        }
      }
      filingRows.push(groupHeaderRow('unfiled', t.uncategorized, unfiled, unfiled.some((bundle) => bundle.update === true)))
      if (filedFold['unfiled'] !== true) {
        for (const bundle of unfiled) filingRows.push(bundleRow(bundle, false))
      }

      return h('div', { style: panelStyle, 'data-dshpc-panel': 'true' },
        h('h3', { style: headingStyle }, t.panelTitle),
        offline ? h('p', { style: hintStyle }, t.offline) : null,
        h('h4', { style: subHeadingStyle }, t.categoriesHeading),
        ...categoryRows,
        h('h4', { style: subHeadingStyle }, t.assignHeading),
        ...filingRows,
      )
    }

    // ----------------------------------------------------------------
    // module wiring
    // ----------------------------------------------------------------
    const recomHider = (function () {
    const STYLE_ID = 'dsh-context-recom-hider:style'
    const CSS_TAG = 'dsh-context-recom-hider/recom.css'
    const HIDDEN_ATTR = 'data-dsh-recom-hider'
    const RECOM_CLASS = 'lc-recom'
    const SCAN_INTERVAL_MS = 3000

    /** Only the recommendation card itself; never the sibling plugin-info card. */
    const CSS = [
      '/* dsh-context "感谢 / Thanks" recommendation card — hidden by @local/dsh-context-recom-hider */',
      'a.lc-card.' + RECOM_CLASS + ',',
      '.' + RECOM_CLASS + ' {',
      '  display: none !important;',
      '  visibility: hidden !important;',
      '  height: 0 !important;',
      '  min-height: 0 !important;',
      '  margin: 0 !important;',
      '  padding: 0 !important;',
      '  border: 0 !important;',
      '  overflow: hidden !important;',
      '}',
      '',
    ].join('\n')

    /** @type {MutationObserver | null} */
    let observer = null
    let scanTimer = null
    let disposed = false
    let styleEl = null

    function installStyle() {
      if (typeof document === 'undefined') return
      const existing = document.getElementById(STYLE_ID)
      if (existing !== null) {
        styleEl = existing
        return
      }
      const tag = document.createElement('style')
      tag.id = STYLE_ID
      tag.setAttribute('data-plugin-css', CSS_TAG)
      tag.textContent = CSS
      ;(document.head || document.documentElement).appendChild(tag)
      styleEl = tag
    }

    /** Force-hide one card and remember that we touched it. */
    function hideCard(el) {
      if (!el || el.nodeType !== 1) return
      if (el.getAttribute(HIDDEN_ATTR) === 'true') return
      el.setAttribute(HIDDEN_ATTR, 'true')
      if (el.style && typeof el.style.setProperty === 'function') {
        el.style.setProperty('display', 'none', 'important')
      }
    }

    /**
     * Sweep the current DOM. Cheap enough to run on every mutation batch: the
     * query is a single class selector and already-hidden nodes short-circuit.
     */
    function sweep() {
      if (disposed || typeof document === 'undefined') return
      const nodes = document.querySelectorAll('.' + RECOM_CLASS)
      for (const el of nodes) hideCard(el)
    }

    let pending = false
    function scheduleSweep() {
      if (disposed || pending) return
      pending = true
      const run = () => {
        pending = false
        sweep()
      }
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run)
      else setTimeout(run, 0)
    }

    function startObserver() {
      if (typeof MutationObserver !== 'function') return
      observer = new MutationObserver(scheduleSweep)
      observer.observe(document.documentElement, { childList: true, subtree: true })
    }

    /** Undo every inline override we made, so disabling restores the card. */
    function restoreCards() {
      if (typeof document === 'undefined') return
      for (const el of document.querySelectorAll('[' + HIDDEN_ATTR + ']')) {
        el.removeAttribute(HIDDEN_ATTR)
        if (el.style && typeof el.style.removeProperty === 'function') {
          el.style.removeProperty('display')
        }
      }
    }

    function apply(ctx) {
      if (typeof document === 'undefined') return
      installStyle()
      sweep()
      startObserver()
      // Safety net for a re-render that swaps the card without a childList
      // change we can observe (or a page restored from the bfcache).
      scanTimer = setInterval(sweep, SCAN_INTERVAL_MS)

      return () => {
        disposed = true
        if (observer !== null) {
          observer.disconnect()
          observer = null
        }
        if (scanTimer !== null) {
          clearInterval(scanTimer)
          scanTimer = null
        }
        restoreCards()
        if (styleEl !== null && styleEl.parentNode !== null) {
          styleEl.parentNode.removeChild(styleEl)
        }
        styleEl = null
        void ctx
      }
    }

    return {
      // Pure DOM decoration: no service reads at all, so nothing can trip the
      // Cordis "cannot get property … without inject" trap.
      inject: [],
      apply,
      /** Exposed for the offline test harness only; nothing in DSH reads this. */
      internals: { STYLE_ID, CSS_TAG, CSS, HIDDEN_ATTR, RECOM_CLASS, sweep, restoreCards },
    }
    })()
    return {
      // The module always applies; pluginSections is waited for inside apply.
      inject: ['slots'],
      apply(ctx) {
        if (typeof document === 'undefined') return

        // Hub management panel in the detail pane.
        ctx.slots.inject('plugins.section.detail', () => {
          hubDetailDispose = ctx.slots.register({
            name: 'plugins.section.detail',
            key: HUB_ID,
          }, HubDetail)
        })

        // Workspace sections: the hub plus one section per category.
        secHandle = ctx.inject(['pluginSections'], (scope) => {
          secScope = scope
          scope.effect(() => {
            rebuildSections()
            return () => {
              secScope = null
              teardownSections()
            }
          }, 'dshpc: workspace sections')
        })

        // Host bundle listing for display titles and the filing panel.
        remScope = ctx.inject(['remote', 'remote:pluginManager'], (scope) => {
          scope.effect(() => {
            void refreshBundles(scope)
            return () => {
              if (unbindChanges !== null) { unbindChanges(); unbindChanges = null }
            }
          }, 'dshpc: bundle listing')
        })

        // Group fold toggles + drag engine: delegated at the document so the
        // handlers reach the nodes no matter which ones React re-renders.
        const onGroupHeaderClick = (event) => {
          if (disposed || dragState !== null) return
          const target = event.target
          if (!(target instanceof Element) || typeof target.closest !== 'function') return
          if (target.closest('[' + HANDLE_ATTR + ']') !== null) return
          const section = target.closest('section[data-mine-group]')
          if (section === null) return
          const header = groupHeader(section)
          if (header === null || !header.contains(target)) return
          const groupId = section.getAttribute('data-mine-group')
          if (groupId === null || groupId === '') return
          const legacy = { basic: 'builtin', extensions: 'experimental' }
          const key = legacy[groupId] ?? groupId
          commit({
            ...state,
            collapsedGroups: { ...state.collapsedGroups, [key]: !groupCollapsed(groupId) },
          })
        }
        document.addEventListener('click', onGroupHeaderClick, true)
        builtinClickUnbind = () => { document.removeEventListener('click', onGroupHeaderClick, true) }
        document.addEventListener('pointerdown', onDragPointerDown)
        dragPointerUnbind = () => { document.removeEventListener('pointerdown', onDragPointerDown) }
        if (typeof MutationObserver === 'function') {
          builtinObserver = new MutationObserver(scheduleBuiltinScan)
          builtinObserver.observe(document.documentElement, { childList: true, subtree: true })
        }
        builtinTimer = setInterval(scheduleBuiltinScan, SCAN_INTERVAL_MS)
        scheduleBuiltinScan()

        void load()

        let recomDispose = null
        try {
          const maybe = recomHider.apply(ctx)
          if (typeof maybe === 'function') recomDispose = maybe
        } catch (error) {
          console.warn('[dsh-plugin-categories] recomHider apply failed; skipping', error)
        }

        return () => {
          disposed = true
          if (secHandle !== null) { try { secHandle.dispose() } catch { /* scope already gone */ } secHandle = null }
          if (remScope !== null) { try { remScope.dispose() } catch { /* scope already gone */ } remScope = null }
          if (hubDetailDispose !== null) { try { hubDetailDispose() } catch { /* already gone */ } hubDetailDispose = null }
          if (builtinClickUnbind !== null) { builtinClickUnbind(); builtinClickUnbind = null }
          if (dragPointerUnbind !== null) { dragPointerUnbind(); dragPointerUnbind = null }
          if (builtinObserver !== null) { builtinObserver.disconnect(); builtinObserver = null }
          if (builtinTimer !== null) { clearInterval(builtinTimer); builtinTimer = null }
          if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null }
          teardownSections()
          stripBuiltin()
          if (recomDispose !== null) { try { recomDispose() } catch { /* already gone */ } }
          void loaded
        }
      },
    }
  },
})
