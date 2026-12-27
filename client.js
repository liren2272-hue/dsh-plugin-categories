/**
 * dsh-plugin-categories — client half, v2.0.0.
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
    const SCAN_INTERVAL_MS = 3000

    // ----------------------------------------------------------------
    // copy
    // ----------------------------------------------------------------
    const zh = {
      hubLabel: '插件分类',
      manageEntry: '管理分类…',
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
    }
    const en = {
      hubLabel: 'Plugin categories',
      manageEntry: 'Manage categories…',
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
        collapsedGroups: {},
      }
    }

    function normalize(raw) {
      const out = emptyState()
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out
      if (raw.version !== SCHEMA_VERSION) return out
      if (raw.uncategorizedCollapsed === true) out.uncategorizedCollapsed = true
      if (raw.collapsedGroups !== null && typeof raw.collapsedGroups === 'object' && !Array.isArray(raw.collapsedGroups)) {
        for (const key of ['basic', 'extensions']) {
          if (raw.collapsedGroups[key] === true) out.collapsedGroups[key] = true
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
        out.categories.push({ id, name, collapsed: entry.collapsed === true, packages })
      }
      const claimed = new Set()
      for (const category of out.categories) {
        category.packages = category.packages.filter((name) => {
          if (claimed.has(name)) return false
          claimed.add(name)
          return true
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
    let builtinClickUnbind = null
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
      applyBuiltinFold()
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
      applyBuiltinFold()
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

    function hubSnapshot() {
      return {
        label: t.hubLabel,
        entries: [{ id: HUB_MANAGE, label: t.manageEntry }],
      }
    }

    function categorySnapshot(category) {
      return {
        label: category.name,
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

    function addCategory(rawName) {
      const name = clampName(rawName)
      if (name === '') return null
      const category = { id: makeId(), name, collapsed: false, packages: [] }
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

    function moveCategory(id, direction) {
      const index = state.categories.findIndex((entry) => entry.id === id)
      const target = index + direction
      if (index < 0 || target < 0 || target >= state.categories.length) return
      const list = state.categories.slice()
      const [moved] = list.splice(index, 1)
      list.splice(target, 0, moved)
      commit({ ...state, categories: list })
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

    function builtinCollapsed() {
      return state.collapsedGroups.basic === true
    }

    function applyBuiltinFold() {
      if (disposed || typeof document === 'undefined') return
      const section = builtinSection()
      if (section === null) return
      const header = builtinHeader(section)
      const entries = builtinEntries(section)
      if (header === null || entries === null) return
      let button = header.querySelector('[' + TOGGLE_ATTR + ']')
      if (button === null) {
        button = document.createElement('button')
        button.setAttribute(TOGGLE_ATTR, 'true')
        button.type = 'button'
        button.style.cssText = 'background:none;border:0;cursor:pointer;padding:2px 6px;margin-right:2px;color:inherit;font:inherit;line-height:1;flex:none'
        header.insertBefore(button, header.firstChild)
      }
      const collapsed = builtinCollapsed()
      button.textContent = collapsed ? '▸' : '▾'
      button.title = collapsed ? t.expandGroup : t.collapseGroup
      button.setAttribute('aria-label', button.title)
      button.setAttribute('aria-expanded', String(!collapsed))
      if (collapsed) {
        if (entries.style.display !== 'none') entries.style.setProperty('display', 'none')
      } else if (entries.style.display === 'none') {
        entries.style.removeProperty('display')
      }
    }

    function scheduleBuiltinScan() {
      if (disposed || builtinScanQueued) return
      builtinScanQueued = true
      const run = () => {
        builtinScanQueued = false
        try { applyBuiltinFold() } catch { /* page not ready yet */ }
      }
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run)
      else setTimeout(run, 0)
    }

    function stripBuiltin() {
      for (const node of Array.from(document.querySelectorAll('[' + TOGGLE_ATTR + ']'))) node.remove()
      const section = builtinSection()
      if (section !== null) {
        const entries = builtinEntries(section)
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
          if (name === '') continue
          const title = localizedText(bundle.meta && bundle.meta.title, name)
          next.push({ name, title })
          nextTitles.set(name, title)
        }
        next.sort((a, b) => a.title.localeCompare(b.title))
        bundleList = next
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
      const [manual, setManual] = React.useState('')
      const [manualCat, setManualCat] = React.useState('')
      const [pendingDelete, setPendingDelete] = React.useState(null)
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
            if (event.key === 'Enter' && addCategory(draft) !== null) setDraft('')
          },
        }),
        h('button', {
          type: 'button',
          style: buttonStyle,
          onClick: () => { if (addCategory(draft) !== null) setDraft('') },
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

      const filingRows = [h('p', { key: 'memberHint', style: hintStyle }, t.memberHint)]
      if (!listReady) {
        filingRows.push(h('p', { key: 'listHint', style: hintStyle }, t.listUnavailable))
      }
      for (const bundle of bundleList) {
        const current = categoryIdOf(bundle.name)
        filingRows.push(h('div', { key: bundle.name, style: rowStyle },
          h('span', { style: labelStyle, title: bundle.name }, bundle.title),
          h('select', {
            value: current ?? '',
            'aria-label': t.assignAria,
            style: selectStyle,
            onChange: (event) => assignPackage(bundle.name, event.target.value === '' ? null : event.target.value),
          },
            h('option', { value: '' }, t.uncategorized),
            ...categoryOptions(),
          ),
        ))
      }
      filingRows.push(h('div', { key: 'manual', style: rowStyle },
        h('input', {
          value: manual,
          placeholder: t.pkgPlaceholder,
          'aria-label': t.pkgPlaceholder,
          style: inputStyle,
          onChange: (event) => setManual(event.target.value),
          onKeyDown: (event) => {
            if (event.key === 'Enter' && manual !== '') { assignPackage(manual, manualCat === '' ? null : manualCat); setManual('') }
          },
        }),
        h('select', {
          value: manualCat,
          'aria-label': t.assignAria,
          style: selectStyle,
          onChange: (event) => setManualCat(event.target.value),
        },
          h('option', { value: '' }, t.uncategorized),
          ...categoryOptions(),
        ),
        h('button', {
          type: 'button',
          style: buttonStyle,
          disabled: manual === '',
          onClick: () => { assignPackage(manual, manualCat === '' ? null : manualCat); setManual('') },
        }, t.manualAdd),
      ))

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

        // Built-in group fold toggle: delegated at the document so the click
        // reaches the handler no matter which node React re-renders around it.
        const onBuiltinHeaderClick = (event) => {
          if (disposed) return
          const target = event.target
          if (!(target instanceof Element) || typeof target.closest !== 'function') return
          const section = target.closest('section[data-mine-group="builtin"]')
          if (section === null) return
          const header = builtinHeader(section)
          if (header === null || !header.contains(target)) return
          commit({
            ...state,
            collapsedGroups: { ...state.collapsedGroups, basic: !builtinCollapsed() },
          })
        }
        document.addEventListener('click', onBuiltinHeaderClick, true)
        builtinClickUnbind = () => { document.removeEventListener('click', onBuiltinHeaderClick, true) }
        if (typeof MutationObserver === 'function') {
          builtinObserver = new MutationObserver(scheduleBuiltinScan)
          builtinObserver.observe(document.documentElement, { childList: true, subtree: true })
        }
        builtinTimer = setInterval(scheduleBuiltinScan, SCAN_INTERVAL_MS)
        scheduleBuiltinScan()

        void load()

        return () => {
          disposed = true
          if (secHandle !== null) { try { secHandle.dispose() } catch { /* scope already gone */ } secHandle = null }
          if (remScope !== null) { try { remScope.dispose() } catch { /* scope already gone */ } remScope = null }
          if (hubDetailDispose !== null) { try { hubDetailDispose() } catch { /* already gone */ } hubDetailDispose = null }
          if (builtinClickUnbind !== null) { builtinClickUnbind(); builtinClickUnbind = null }
          if (builtinObserver !== null) { builtinObserver.disconnect(); builtinObserver = null }
          if (builtinTimer !== null) { clearInterval(builtinTimer); builtinTimer = null }
          if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null }
          teardownSections()
          stripBuiltin()
          void loaded
        }
      },
    }
  },
})
