(() => {
  // Notification selectors and incremental observation adapted from:
  // https://github.com/insin/control-panel-for-twitter/blob/fc26ba226b3e86b2d8ba341dc796698f4c02a014/script.js
  // https://github.com/Bihruze/x-reply/blob/ac5446956859be8caea533cb70095eee0f5643bd/notifications.js
  // Reuse permission confirmed by repository owner; no upstream auto-post code.
  const api = globalThis.ZaneReplyCopilotContent;
  if (!api || window.top !== window) return;
  const key = Symbol.for("xrh.notification-assistant.v1");
  if (globalThis[key]) return;
  globalThis[key] = true;
  const marker = "data-xrh-notification-actions";
  const rowSelector = 'article[data-testid="notification"],article[data-testid="tweet"],article:has([data-engagement-action="reply"])';
  const route = () => /^\/notifications(?:\/(?:mentions|priority|verified))?\/?$/.test(location.pathname);
  const visible = node => node && !node.closest('[hidden],[inert],[aria-hidden="true"],[role="dialog"]');
  const account = () => {
    const links = [...document.querySelectorAll('a[data-testid="AppTabBar_Profile_Link"][href],nav a[aria-label="Profile"][href],nav a[aria-label="个人资料"][href]')].filter(visible);
    const names = new Set();
    for (const link of links) {
      const url = new URL(link.href, location.href);
      if (url.origin === location.origin && /^\/[a-zA-Z0-9_]{1,15}\/?$/.test(url.pathname)) names.add(url.pathname.split("/")[1].toLowerCase());
    }
    return names.size === 1 ? [...names][0] : null;
  };
  const storageKey = (viewer, id) => "xrh.notification.v1:" + viewer + ":" + id;
  const owned = (article, node) => node.closest("article") === article && !api.postExtractor.isQuoteContent(node, article);
  function target(article) {
    if (!route() || !visible(article) || article.parentElement?.closest("article")) return null;
    const viewer = account();
    if (!viewer) return null;
    const post = api.postExtractor.extractPost(article);
    if (!post.ok || !/^\d+$/.test(post.statusId) || !post.sourceUrl) return null;
    const url = new URL(post.sourceUrl, location.href);
    if (url.origin !== location.origin || !/^\/[A-Za-z0-9_]{1,15}\/status\/\d+\/?$/.test(url.pathname) || url.pathname.split("/")[3] !== post.statusId) return null;
    const controls = [...article.querySelectorAll('button,[role="button"],a')].filter(n => owned(article,n) && visible(n) && api.replyDetector.isReplyControl(n) && !n.disabled && n.getAttribute("aria-disabled") !== "true");
    if (controls.length !== 1) return null;
    // The actual native Reply remains the only AI activation; no synthetic click.
    return {viewer,id:post.statusId,url:url.href,control:controls[0],key:storageKey(viewer,post.statusId)};
  }
  const mounted = new Map();
  function remove(article) {
    const entry = mounted.get(article);
    if (!entry) return;
    entry.bar.remove();
    mounted.delete(article);
  }
  async function mount(article, t) {
    const bar = document.createElement("div");
    bar.setAttribute(marker,"");
    bar.style.cssText = "display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:6px 0;font-size:13px";
    const hint = document.createElement("span");
    hint.textContent = "AI 回复：点击原生回复按钮";
    const original = document.createElement("a");
    original.href = t.url; original.textContent = "查看原帖";
    const done = document.createElement("button");
    done.type = "button"; done.textContent = "读取状态…"; done.disabled = true;
    done.style.cssText = "font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:12px;padding:3px 9px;cursor:pointer";
    bar.append(hint,original,done);
    // Keep extension actions from triggering the parent notification navigation.
    for (const event of ["click","pointerdown","keydown"]) bar.addEventListener(event,e=>e.stopPropagation());
    const entry = {bar,key:t.key,url:t.url,control:t.control};
    mounted.set(article,entry); article.append(bar);
    let handled = false;
    function live() { const now = target(article); return mounted.get(article) === entry && bar.isConnected && now?.key === t.key && now.url === t.url; }
    function render() { done.textContent = handled ? "已处理 · 撤销" : "标记已处理"; done.setAttribute("aria-pressed",String(handled)); }
    try {
      handled = (await chrome.storage.local.get(t.key))[t.key] === true;
      if (!live()) return;
      render(); done.disabled = false;
    } catch { if (live()) done.textContent = "状态不可用"; }
    done.addEventListener("click",async e=>{
      if (!e.isTrusted || !live() || done.disabled) return;
      done.disabled = true;
      try {
        if (handled) await chrome.storage.local.remove(t.key);
        else await chrome.storage.local.set({[t.key]:true});
        if (live()) { handled = !handled; render(); }
      } catch { if (live()) done.textContent = "保存失败 · 重试"; }
      finally { if (live()) done.disabled = false; }
    });
  }
  let timer = null;
  function scan() {
    timer = null;
    for (const [article,entry] of mounted) {
      const t = article.isConnected ? target(article) : null;
      if (!t || t.key !== entry.key || t.url !== entry.url || t.control !== entry.control || !entry.bar.isConnected) remove(article);
    }
    if (!route()) return;
    const columns = [...document.querySelectorAll('main [data-testid="primaryColumn"]')].filter(visible);
    if (columns.length !== 1) return;
    for (const article of columns[0].querySelectorAll(rowSelector)) {
      if (mounted.has(article)) continue;
      const t = target(article);
      if (t) void mount(article,t);
    }
  }
  function schedule() { if (timer === null) timer = setTimeout(scan,80); }
  const observer = new MutationObserver(schedule);
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["href","data-testid","data-engagement-action","aria-hidden","hidden","inert"]});
  window.addEventListener("popstate",schedule);
  window.addEventListener("pagehide",()=>{observer.disconnect();if(timer!==null)clearTimeout(timer);for(const article of mounted.keys())remove(article);},{once:true});
  schedule();
})();
