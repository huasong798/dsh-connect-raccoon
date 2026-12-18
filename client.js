/**
 * dsh-connect-raccoon — browser half: the 《插件设置》 card for 商汤小浣熊.
 * Adapted from @jamesguooo/dsh-raccoon-connect (MIT, Copyright (c) 2026
 * nk6tnyvw2z-pixel); see THIRD_PARTY_NOTICES.md.
 *
 * Plain JS (no JSX): the host page bundles client plugins itself and React is
 * requested through the module loader factory.
 */
window.__ModuleLoader__.load({
  id: "dsh-connect-raccoon",
  factory: (require) => {
    const React = require("react")
    const h = React.createElement
    window.__RC_ERR__ = window.__RC_ERR__ || []
    const note = (where, error) => {
      try {
        window.__RC_ERR__.push(where + ": " + String((error && error.stack) || error))
      } catch {}
    }

    // Host routes — literal here and in the host half: the two halves build independently.
    const BASE = "/plugins/dsh-connect-raccoon"
    const STATUS_PATH = `${BASE}/status`
    const LOGIN_PATH = `${BASE}/login`
    const MODELS_PATH = `${BASE}/models`
    const AUTH_PATH = `${BASE}/auth`
    const KEY_HEADER = "x-dsh-connect-raccoon-key"

    const zh = {
      title: "商汤小浣熊",
      subtitle: "接入商汤小浣熊（xiaohuanxiong.com）模型。",
      signedIn: "已登录",
      desktopAccount: "桌面端登录态",
      signedOut: "未登录",
      expired: "登录已过期",
      tabAccount: "账号",
      tabModels: "模型",
      signIn: "扫码登录",
      signInHint: "点击「扫码登录」，用手机扫描卡片里出现的二维码；登录成功这里会自动刷新。",
      scanHint: "用微信扫描卡片中的二维码，并在手机上确认登录；登录成功后这里会自动刷新。",
      openLogin: "打开小浣熊工作台",
      qrAlt: "小浣熊扫码登录二维码",
      waiting: "等待扫码…",
      starting: "正在生成二维码…",
      scanned: "已扫码，请在手机上确认登录",
      qrCanceled: "二维码已取消，已自动刷新，请重新扫码",
      qrExpired: "二维码已过期，已自动刷新，请重新扫码",
      pollError: "轮询登录状态失败：",
      loginSessionLost: "登录会话已失效，请刷新页面后重试",
      cancel: "取消",
      account: "账号",
      uid: "ID",
      phone: "手机号",
      credits: "积分",
      creditsError: "积分获取失败：",
      refresh: "刷新",
      reward: "领取登录奖励",
      rewardDone: (n) => `已领取 ${n} 积分`,
      rewardNone: "本次没有可领取的登录奖励（可能已经领取过）",
      logout: "退出登录",
      models: "模型目录",
      modelCount: "个模型",
      search: "搜索模型",
      enableAll: "全部启用",
      disableAll: "全部停用",
      freeTag: "免费",
      rateTag: "倍率",
      catalogLive: "实时目录",
      catalogSaved: "上次保存的目录",
      catalogFallback: "内置目录",
      catalogUpdated: "更新于",
      catalogError: "目录刷新失败：",
      refreshCatalog: "刷新目录",
      errorLoad: "读取状态失败",
      retry: "重试",
      loginDone: "登录成功",
      loginError: "登录失败",
      signedOutHint: "登录后才会显示并启用模型。",
      authExpiredHint: "登录状态已失效，请重新扫码登录。",
      shimFailed: "本地转发服务启动失败，模型暂时不可用。",
      versionPrefix: "v",
    }
    const en = {
      title: "SenseTime Raccoon",
      subtitle: "Connect SenseTime 小浣熊 (xiaohuanxiong.com) models.",
      signedIn: "Signed in",
      desktopAccount: "Desktop app session",
      signedOut: "Signed out",
      expired: "Session expired",
      tabAccount: "Account",
      tabModels: "Models",
      signIn: "Sign in by QR",
      signInHint: "Click “Sign in by QR” and scan the code shown in this card with your phone; the card refreshes once you are signed in.",
      scanHint: "Scan the QR code in this card with WeChat and confirm the sign-in on your phone; the card refreshes automatically once you are signed in.",
      openLogin: "Open the 小浣熊 workbench",
      qrAlt: "小浣熊 QR login code",
      waiting: "Waiting for scan…",
      starting: "Generating QR code…",
      scanned: "Scanned — confirm the sign-in on your phone",
      qrCanceled: "The scan was cancelled; the QR code was refreshed — please scan again",
      qrExpired: "The QR code expired; it was refreshed — please scan again",
      pollError: "Could not check the sign-in status: ",
      loginSessionLost: "The sign-in session expired — refresh the page and try again",
      cancel: "Cancel",
      account: "Account",
      uid: "ID",
      phone: "Phone",
      credits: "Points",
      creditsError: "Points unavailable: ",
      refresh: "Refresh",
      reward: "Claim login reward",
      rewardDone: (n) => `Claimed ${n} points`,
      rewardNone: "No login reward to claim this time (already claimed?).",
      logout: "Sign out",
      models: "Model catalog",
      modelCount: "models",
      search: "Search models",
      enableAll: "Enable all",
      disableAll: "Disable all",
      freeTag: "Free",
      rateTag: "Rate",
      catalogLive: "Live catalog",
      catalogSaved: "Last saved catalog",
      catalogFallback: "Built-in catalog",
      catalogUpdated: "Updated",
      catalogError: "Catalog refresh failed: ",
      refreshCatalog: "Refresh catalog",
      errorLoad: "Could not read status",
      retry: "Retry",
      loginDone: "Signed in",
      loginError: "Sign-in failed",
      signedOutHint: "Models appear after you sign in.",
      authExpiredHint: "The session expired — scan the QR code to sign in again.",
      shimFailed: "The local forwarding service failed to start; models are temporarily unavailable.",
      versionPrefix: "v",
    }
    const L = typeof navigator !== "undefined" && /^zh/i.test(navigator.language || "") ? zh : en

    const css = `
      .rc-card{border:.5px solid var(--dsw-alias-border-l2,#dedee3);border-radius:var(--dsw-radius-panel,12px);background:var(--dsw-alias-bg-layer-1,#fff);overflow:hidden}
      .rc-head{display:flex;align-items:center;gap:10px;width:100%;padding:14px 16px;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
      .rc-head:hover{background:var(--dsw-alias-interactive-bg-hover,#f1f1f3)}
      .rc-title{font-size:14px;font-weight:600}
      .rc-sub{color:var(--dsw-alias-label-secondary,#74747c);font-size:12px;margin-top:2px}
      .rc-chev{margin-left:auto;color:var(--dsw-alias-label-tertiary,#9a9aa3);transition:transform .15s}
      .rc-chev.rc-open{transform:rotate(90deg)}
      .rc-tabs{display:flex;gap:4px;padding:3px;border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-2,#f1f1f3);width:fit-content}
      .rc-tab{display:flex;align-items:center;gap:6px;height:28px;padding:0 12px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#74747c);font:inherit;font-size:13px;cursor:pointer}
      .rc-tab:hover{color:var(--dsw-alias-label-primary,#25252a)}
      .rc-tab[aria-selected="true"]{background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#25252a);box-shadow:0 .5px 2px rgba(0,0,0,.08)}
      .rc-dot{width:7px;height:7px;border-radius:99px;background:var(--dsw-alias-label-tertiary,#9a9aa3);flex:none}
      .rc-dot.rc-dot-on{background:var(--dsw-alias-state-success-primary,#2f9e44)}
      .rc-dot.rc-dot-load{background:var(--dsw-alias-state-warning-primary,#d98416)}
      .rc-body{padding:2px 16px 16px;display:flex;flex-direction:column;gap:12px}
      .rc-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .rc-row-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-left:auto}
      .rc-label{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#74747c)}
      .rc-badge{font-size:11px;padding:2px 8px;border-radius:99px;border:.5px solid var(--dsw-alias-border-l2,#dedee3);color:var(--dsw-alias-label-secondary,#74747c);white-space:nowrap}
      .rc-badge.rc-good{color:var(--dsw-alias-state-business-primary,#4176e6);border-color:currentColor}
      .rc-badge.rc-free{color:var(--dsw-alias-state-success-primary,#2f9e44);border-color:currentColor}
      .rc-input,.rc-button{height:30px;padding:0 10px;color:var(--dsw-alias-label-primary,#25252a);background:var(--dsw-alias-bg-layer-1,#fff);border:.5px solid var(--dsw-alias-border-l4,#d4d6db);border-radius:var(--dsw-radius-md,8px);font:inherit;font-size:13px}
      .rc-input{flex:1;min-width:160px}
      .rc-button{cursor:pointer;white-space:nowrap}
      .rc-button:hover{background:var(--dsw-alias-interactive-bg-hover,#f1f1f3)}
      .rc-button:disabled{opacity:.5;cursor:default}
      .rc-button.rc-primary{background:var(--dsw-alias-state-business-primary,#4176e6);border-color:transparent;color:#fff}
      .rc-button.rc-primary:hover{filter:brightness(1.05)}
      .rc-button.rc-danger{color:var(--dsw-alias-state-danger-primary,#d94a4a);border-color:currentColor}
      .rc-note{font-size:11px;color:var(--dsw-alias-label-tertiary,#9a9aa3);line-height:1.5}
      .rc-ok{font-size:12px;color:var(--dsw-alias-state-success-primary,#2f9e44)}
      .rc-error{font-size:12px;color:var(--dsw-alias-state-error-primary,#bd4747)}
      .rc-models{display:flex;flex-direction:column;gap:2px;max-height:280px;overflow:auto;border:.5px solid var(--dsw-alias-border-l2,#dedee3);border-radius:var(--dsw-radius-md,8px);padding:6px}
      .rc-model{display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:6px;font-size:13px;flex-wrap:nowrap;min-width:0}
      .rc-model:hover{background:var(--dsw-alias-interactive-bg-hover,#f1f1f3)}
      .rc-model input{accent-color:var(--dsw-alias-state-business-primary,#4176e6);flex:none}
      .rc-model-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .rc-model-id{flex:0 1 auto;min-width:0;max-width:38%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary,#9a9aa3);font-size:11px}
      .rc-model .rc-badge{flex:none}
      .rc-check{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--dsw-alias-label-secondary,#74747c);cursor:pointer}
      .rc-check input{accent-color:var(--dsw-alias-state-business-primary,#4176e6)}
      .rc-link{color:var(--dsw-alias-state-business-primary,#4176e6);text-decoration:none;cursor:pointer}
      .rc-qr{display:flex;justify-content:center;margin-top:10px}
      .rc-qr img{display:block;width:160px;height:160px;border-radius:8px;background:#fff;padding:4px;box-sizing:border-box}
      @media(prefers-reduced-motion:reduce){.rc-chev{transition:none}}
    `

    const timeText = (ms) => {
      if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return ""
      const d = new Date(ms)
      return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
    }

    const isStatus = (value) => typeof value === "object" && value !== null && !Array.isArray(value) && value.status === "ok"

    /** One row of the model list: the toggle, the name, the id and its badges. */
    function modelRow(m, rowOptions) {
      const { busy, setModelEnabled } = rowOptions
      return h("label", { key: m.id, className: "rc-model" },
        h("input", {
          type: "checkbox",
          checked: m.enabled !== false,
          disabled: busy,
          onChange: (e) => { void setModelEnabled(m.id, e.target.checked) },
        }),
        h("span", { className: "rc-model-name", title: m.name }, m.name),
        h("span", { className: "rc-model-id", title: m.id }, m.id),
        m.free === true
          ? h("span", { className: "rc-badge rc-free" }, L.freeTag)
          : (typeof m.rate === "number" ? h("span", { className: "rc-badge" }, `x${m.rate}`) : null))
    }

    function RaccoonCard() {
      const [open, setOpen] = React.useState(false)
      const [active, setActive] = React.useState("account")
      const [status, setStatus] = React.useState(null)
      const [loadError, setLoadError] = React.useState(null)
      const [loading, setLoading] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const [noticeOk, setNoticeOk] = React.useState(false)
      const [login, setLogin] = React.useState(null)
      const [starting, setStarting] = React.useState(false)
      const [query, setQuery] = React.useState("")
      const loadId = React.useRef(0)
      const loginKeyRef = React.useRef(null)
      const loadRef = React.useRef(null)

      const load = React.useCallback(async () => {
        loginKeyRef.current = loginKeyRef.current ?? null
        const requestId = ++loadId.current
        setLoading(true)
        try {
          const res = await fetch(STATUS_PATH, { headers: { accept: "application/json" } })
          if (!res.ok) throw new Error(String(res.status))
          const doc = await res.json()
          if (requestId !== loadId.current) return
          if (isStatus(doc)) {
            setStatus(doc)
            setLoadError(null)
            loginKeyRef.current = doc.loginKey
          } else setLoadError(L.errorLoad)
        } catch {
          if (requestId === loadId.current) setLoadError(L.errorLoad)
        } finally {
          if (requestId === loadId.current) setLoading(false)
        }
      }, [])
      loadRef.current = load

      React.useEffect(() => {
        void load()
        const timer = setInterval(() => void load(), 60_000)
        return () => clearInterval(timer)
      }, [load])

      // While a QR login is pending, poll every 2 s until it completes, errors,
      // or the card drops the pending state. The effect keys on "is a login
      // pending" only — QR rotation and stage updates must not restart the poll.
      const loginActive = login !== null
      React.useEffect(() => {
        if (!loginActive) return
        let stopped = false
        let failures = 0
        const fail = (message) => {
          setLogin(null)
          setNoticeOk(false)
          setNotice(message)
        }
        let inFlight = false
        const tick = async () => {
          // A slow upstream poll must not overlap the next interval tick: two
          // concurrent polls could race on the one-time success response.
          if (inFlight) return
          inFlight = true
          try {
            const key = loginKeyRef.current
            if (key === null) {
              fail(L.loginSessionLost)
              return
            }
            let res
            try {
              res = await fetch(LOGIN_PATH, {
                method: "POST",
                headers: { "content-type": "application/json", [KEY_HEADER]: key },
                body: JSON.stringify({ action: "poll" }),
              })
            } catch (error) {
              if (stopped) return
              failures += 1
              const detail = String(error?.message ?? error)
              setLogin(prev => prev && { ...prev, warning: detail })
              if (failures >= 5) fail(`${L.pollError}${detail}`)
              return
            }
            if (stopped) return
            if (res.status === 204) return
            const doc = await res.json().catch(() => undefined)
            if (stopped) return
            if (!res.ok) {
              fail(doc?.error || `${L.loginError}: HTTP ${res.status}`)
              return
            }
            failures = 0
            if (doc?.status === "complete") {
              setLogin(null)
              setNoticeOk(true)
              setNotice(L.loginDone)
              await loadRef.current?.()
              return
            }
            if (doc?.status === "error") {
              fail(doc.error || L.loginError)
              return
            }
            if (doc?.status !== "pending") return
            setLogin(prev => {
              if (prev === null) return prev
              const next = {
                url: doc.authUrl || prev.url,
                qrImage: typeof doc.qrImage === "string" ? doc.qrImage : prev.qrImage,
                pageUrl: doc.loginPageUrl || prev.pageUrl,
                stage: doc.stage || prev.stage,
                reason: doc.reason || prev.reason,
                warning: doc.warning || null,
              }
              const same = next.url === prev.url && next.qrImage === prev.qrImage &&
                next.pageUrl === prev.pageUrl && next.stage === prev.stage &&
                next.reason === prev.reason && next.warning === prev.warning
              return same ? prev : next
            })
          } finally {
            inFlight = false
          }
        }
        const timer = setInterval(() => void tick(), 2000)
        void tick()
        return () => {
          stopped = true
          clearInterval(timer)
        }
      }, [loginActive])

      const call = async (path, body, key) => {
        setBusy(true)
        try {
          const res = await fetch(path, {
            method: "POST",
            headers: { "content-type": "application/json", [KEY_HEADER]: key },
            body: JSON.stringify(body),
          })
          if (res.status === 204) return { ok: true }
          const doc = await res.json().catch(() => undefined)
          if (!res.ok) return { ok: false, error: doc?.error ?? `HTTP ${res.status}` }
          return { ok: true, doc }
        } catch (error) {
          return { ok: false, error: String(error?.message ?? error) }
        } finally {
          setBusy(false)
        }
      }

      const startLogin = async () => {
        if (status === null) return
        setNotice(null)
        setStarting(true)
        try {
          const result = await call(LOGIN_PATH, { action: "begin" }, loginKeyRef.current ?? status.loginKey)
          if (result.ok && result.doc?.authUrl) {
            setLogin({
              url: result.doc.authUrl,
              qrImage: result.doc.qrImage,
              pageUrl: result.doc.loginPageUrl,
              stage: result.doc.stage || "waiting",
              warning: null,
            })
          } else if (!result.ok) {
            setNoticeOk(false)
            setNotice(result.error)
          } else {
            setNoticeOk(false)
            setNotice(L.loginError)
          }
        } finally {
          setStarting(false)
        }
      }
      const cancelLogin = async () => {
        if (status === null) return
        await call(LOGIN_PATH, { action: "cancel" }, loginKeyRef.current ?? status.loginKey)
        setLogin(null)
      }
      const logout = async () => {
        if (status === null) return
        const result = await call(AUTH_PATH, { action: "logout" }, status.authKey)
        if (result.ok) {
          setLogin(null)
          setNotice(null)
          await load()
        } else {
          setNoticeOk(false)
          setNotice(result.error)
        }
      }
      const refreshAccount = async () => {
        if (status === null) return
        const result = await call(AUTH_PATH, { action: "refresh" }, status.authKey)
        if (result.ok && isStatus(result.doc)) {
          setStatus(result.doc)
          setLoadError(null)
          loginKeyRef.current = result.doc.loginKey
        } else if (!result.ok) {
          setNoticeOk(false)
          setNotice(result.error)
        }
      }
      const claimReward = async () => {
        if (status === null) return
        const result = await call(AUTH_PATH, { action: "reward" }, status.authKey)
        if (result.ok) {
          const info = result.doc
          setNoticeOk(info?.granted === true)
          setNotice(info?.granted === true ? L.rewardDone(info.points ?? 3000) : L.rewardNone)
          await load()
        } else {
          setNoticeOk(false)
          setNotice(result.error)
        }
      }
      const setModelEnabled = async (model, enabled) => {
        if (status === null) return
        const result = await call(MODELS_PATH, { action: "set-model", model, enabled }, status.modelsKey)
        if (result.ok) await load()
        else { setNoticeOk(false); setNotice(result.error) }
      }
      const setAllEnabled = async (enabled) => {
        if (status === null) return
        const result = await call(MODELS_PATH, { action: "set-all", enabled }, status.modelsKey)
        if (result.ok) await load()
        else { setNoticeOk(false); setNotice(result.error) }
      }
      const refreshCatalog = async () => {
        if (status === null) return
        const result = await call(MODELS_PATH, { action: "refresh" }, status.modelsKey)
        if (result.ok) await load()
        else { setNoticeOk(false); setNotice(result.error) }
      }

      const signedIn = status?.auth?.state === "signed-in"
      const catalog = status?.catalog ?? { models: [] }
      const models = Array.isArray(catalog.models) ? catalog.models : []
      const q = query.trim().toLowerCase()
      const shown = q === "" ? models : models.filter(m => `${m.name} ${m.id}`.toLowerCase().includes(q))
      const sourceLabel = catalog.source === "live" ? L.catalogLive : catalog.source === "saved" ? L.catalogSaved : L.catalogFallback
      const dotClass = signedIn ? "rc-dot rc-dot-on" : status === null ? "rc-dot rc-dot-load" : "rc-dot"

      const loginBlock = () => {
        const stageText = login === null
          ? null
          : login.stage === "confirm"
            ? L.scanned
            : login.stage === "refreshed" && login.reason === "canceled"
              ? L.qrCanceled
              : login.stage === "refreshed" && login.reason === "expired"
                ? L.qrExpired
                : L.waiting
        return h("div", null,
          h("div", { className: "rc-row" },
            h("button", { type: "button", className: "rc-button rc-primary", disabled: busy || starting || login !== null, onClick: () => void startLogin() }, starting ? L.starting : L.signIn),
            h("div", { className: "rc-row-actions" },
              login !== null
                ? h("button", { type: "button", className: "rc-button", disabled: busy, onClick: () => void cancelLogin() }, L.cancel)
                : null)),
          login !== null
            ? h("div", null,
                login.qrImage
                  ? h("div", { className: "rc-qr" }, h("img", { src: login.qrImage, alt: L.qrAlt, width: 160, height: 160 }))
                  : null,
                h("div", { className: "rc-row", style: { marginTop: 6 } },
                  h("span", { className: "rc-note", role: "status" }, stageText),
                  h("a", { className: "rc-link", href: login.pageUrl || "https://xiaohuanxiong.com/work/home", target: "_blank", rel: "noreferrer" }, L.openLogin)),
                login.warning
                  ? h("div", { className: "rc-error", style: { marginTop: 4 } }, `${L.pollError}${login.warning}`)
                  : null)
            : null,
          login !== null ? h("div", { className: "rc-note", style: { marginTop: 4 } }, L.scanHint) : null)
      }

      const accountTab = () => {
        if (status === null) return h("div", { className: "rc-note" }, loading ? "…" : "—")
        const auth = status.auth ?? {}
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 10 } },
          auth.state === "signed-in"
            ? h("div", null,
                h("div", { className: "rc-row" },
                  h("span", { className: "rc-label" }, L.account),
                  h("span", { className: "rc-badge rc-good" }, status.profile?.name || L.signedIn),
                  auth.source === "desktop" ? h("span", { className: "rc-badge", title: "无需扫码；如要退出请操作桌面端" }, L.desktopAccount) : null,
                  h("div", { className: "rc-row-actions" },
                    h("button", { type: "button", className: "rc-button", disabled: busy || loading, onClick: () => void refreshAccount() }, loading ? "…" : L.refresh))),
                status.profile?.id ? h("div", { className: "rc-note", style: { marginTop: 4 } }, `${L.uid}: ${status.profile.id}`) : null,
                status.profileError ? h("div", { className: "rc-error", style: { marginTop: 4 } }, status.profileError) : null,
                h("div", { className: "rc-row", style: { marginTop: 8 } },
                  h("span", { className: "rc-label" }, L.credits),
                  status.credits
                    ? h("span", { style: { fontSize: 16, fontWeight: 600 } }, String(status.credits.available))
                    : h("span", { className: "rc-note" }, "—"),
                  status.creditsError ? h("span", { className: "rc-error" }, L.creditsError + status.creditsError) : null),
                Array.isArray(status.credits?.pools) && status.credits.pools.length > 0
                  ? h("div", { className: "rc-row", style: { marginTop: 4 } },
                      status.credits.pools.map(pool => h("span", { key: pool.key, className: "rc-badge" }, `${pool.label} ${pool.amount}`)))
                  : null,
                h("div", { className: "rc-row", style: { marginTop: 8 } },
                  h("button", { type: "button", className: "rc-button", disabled: busy, onClick: () => void claimReward() }, L.reward),
                  auth.canLogout === true
                    ? h("div", { className: "rc-row-actions" },
                        h("button", { type: "button", className: "rc-button rc-danger", disabled: busy, onClick: () => void logout() }, L.logout))
                    : null))
            : h("div", null,
                h("div", { className: "rc-note", style: { marginBottom: 6 } }, L.signInHint),
                auth.state === "expired"
                  ? h("div", { className: "rc-error", style: { marginBottom: 6 } }, auth.error || L.authExpiredHint)
                  : null,
                loginBlock()))
      }

      const modelsTab = () => {
        if (status === null) return h("div", { className: "rc-note" }, loading ? "…" : "—")
        if (!signedIn) return h("div", { className: "rc-note" }, L.signedOutHint)
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 10 } },
          h("div", { className: "rc-row" },
            h("span", { className: "rc-label" }, L.models),
            h("span", { className: "rc-badge" }, sourceLabel),
            catalog.fetchedAt > 0 ? h("span", { className: "rc-note" }, `${L.catalogUpdated} ${timeText(catalog.fetchedAt)}`) : null,
            h("div", { className: "rc-row-actions" },
              h("button", { type: "button", className: "rc-button", disabled: busy || loading, onClick: () => void refreshCatalog() }, L.refreshCatalog))),
          catalog.error ? h("div", { className: "rc-error" }, L.catalogError + catalog.error) : null,
          h("div", { className: "rc-row" },
            h("input", { className: "rc-input", placeholder: L.search, value: query, onChange: (e) => setQuery(e.target.value) })),
          h("div", { className: "rc-note" }, `${shown.length} ${L.modelCount} · ${L.freeTag} ${shown.filter(m => m.free === true).length}`),
          h("div", { className: "rc-models" },
            shown.length === 0
              ? h("div", { className: "rc-note" }, "—")
              : shown.map(m => modelRow(m, { busy, setModelEnabled }))),
          h("div", { className: "rc-row" },
            h("button", { type: "button", className: "rc-button", disabled: busy, onClick: () => void setAllEnabled(true) }, L.enableAll),
            h("button", { type: "button", className: "rc-button", disabled: busy, onClick: () => void setAllEnabled(false) }, L.disableAll)))
      }

      return h("div", { className: "rc-card" },
        h("style", null, css),
        h("button", { type: "button", className: "rc-head", onClick: () => setOpen(v => !v), "aria-expanded": open },
          h("span", null,
            h("span", { className: "rc-title" }, L.title),
            h("div", { className: "rc-sub" }, L.subtitle, status?.version ? ` · ${L.versionPrefix}${status.version}` : null)),
          status
            ? (signedIn
                ? h("span", { className: "rc-badge rc-good" }, status.profile?.name || L.signedIn)
                : h("span", { className: "rc-badge" }, status.auth?.state === "expired" ? L.expired : L.signedOut))
            : null,
          h("span", { className: `rc-chev${open ? " rc-open" : ""}`, "aria-hidden": "true" }, "›")),
        open
          ? h("div", { className: "rc-body" },
              h("div", { className: "rc-tabs", role: "tablist", "aria-label": L.title },
                h("button", { type: "button", role: "tab", className: "rc-tab", "aria-selected": active === "account", onClick: () => setActive("account") },
                  h("span", { className: dotClass, "aria-hidden": "true" }),
                  h("span", null, L.tabAccount)),
                h("button", { type: "button", role: "tab", className: "rc-tab", "aria-selected": active === "models", onClick: () => setActive("models") },
                  h("span", { className: dotClass, "aria-hidden": "true" }),
                  h("span", null, L.tabModels))),
              loadError
                ? h("div", { className: "rc-error" }, loadError, " ", h("button", { type: "button", className: "rc-button", onClick: () => void load() }, L.retry))
                : null,
              notice !== null ? h("div", { className: noticeOk ? "rc-ok" : "rc-error" }, notice) : null,
              active === "account" ? accountTab() : modelsTab())
          : null)
    }

    /**
     * Join the shared 《插件设置》 block with the same rendezvous protocol the
     * sibling connect plugins use: wait for the host's `settings.section`,
     * attach to the existing container when one is registered, otherwise
     * register it (falling back to attaching when a sibling wins the race).
     */
    const SHARED_SECTION_SLOT = "settings.section"
    const SHARED_SECTION_ID = "plugin-settings"
    const SHARED_SECTION_ORDER = 900
    const SHARED_ITEM_SLOT = "plugin-settings.item"
    const SHARED_ITEM_ID = "dsh-connect-raccoon"
    const SHARED_SECTION_LABEL = "插件设置"

    function PluginSettingsSection(props) {
      return h("ul", {
        style: { display: "flex", flexDirection: "column", gap: 6, padding: 0, listStyle: "none" },
      }, props.renderSlot(SHARED_ITEM_SLOT, {}))
    }

    const inject = ["slots"]

    function apply(ctx) {
      try {
        ctx.slots.inject(SHARED_SECTION_SLOT, () => {
          try {
            const registerContainer = () => {
              if (ctx.slots.entries(SHARED_SECTION_SLOT).some((entry) => entry.options?.id === SHARED_SECTION_ID)) return undefined
              try {
                return ctx.slots.register({
                  name: SHARED_SECTION_SLOT,
                  id: SHARED_SECTION_ID,
                  order: SHARED_SECTION_ORDER,
                  label: () => SHARED_SECTION_LABEL,
                  children: { [SHARED_ITEM_SLOT]: { kind: "list", scope: "root" } },
                }, PluginSettingsSection)
              } catch (error) {
                console.error("[dsh-connect-raccoon] shared plugin-settings block lost the race; attaching to the winner:", error)
                note("container", error)
                return undefined
              }
            }
            const disposeItem = ctx.slots.inject(SHARED_ITEM_SLOT, () => ctx.slots.register({
              name: SHARED_ITEM_SLOT,
              id: SHARED_ITEM_ID,
              order: 50,
            }, () => h(RaccoonCard)))
            let disposeContainer = registerContainer()
            const unsubscribe = ctx.slots.subscribe(SHARED_SECTION_SLOT, () => {
              disposeContainer = registerContainer() ?? disposeContainer
            })
            return () => {
              unsubscribe()
              disposeItem()
              disposeContainer?.()
            }
          } catch (error) {
            console.error("[dsh-connect-raccoon] could not register the settings item:", error)
            note("section-inject", error)
          }
        })
      } catch (error) {
        console.error("[dsh-connect-raccoon] could not register the settings card:", error)
        note("apply", error)
      }
    }

    return { inject, apply }
  },
})
