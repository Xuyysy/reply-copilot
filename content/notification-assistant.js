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
  // Control Panel for Twitter's native SVG type mapping, deliberately only
  // for non-reply notification cards. Unknown icons remain visible.
  const iconTypes = [
    ["M20.884 13.19c-1.351 2.48-4.00","like"],
    ["M17.863 13.44c1.477 1.58 2.366","follow"],
    ["M4.75 3.79l4.603 4.3-1.706 1.8","repost"]
  ];
  function classifyIcon(path) {
    return iconTypes.find(([prefix])=>typeof path==="string"&&path.startsWith(prefix))?.[1] || "unknown";
  }
  // Like Refined GitHub select-notifications, combine explicit type/status
  // filters. Never hide unknown or not-yet-loaded evidence.
  function shouldHide(filter,kind,handled) {
    if(filter==="all"||kind==="unknown")return false;
    if(filter==="pending"||filter==="done")return kind==="reply"&&typeof handled==="boolean"&&handled!==(filter==="done");
    return kind!==filter;
  }
  api.notificationFilters = Object.freeze({classifyIcon,shouldHide});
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
  const mounted = new Map(), filtered = new Set();
  let toolbar=null, selected="all", pageKey="", viewerKey="";
  const filterMarker="data-xrh-notification-filtered";
  function clearFiltered(){for(const node of filtered)node.removeAttribute(filterMarker);filtered.clear();}
  function removeToolbar(){toolbar?.remove();toolbar=null;clearFiltered();}
  function mountToolbar(column){
    if(toolbar?.isConnected&&toolbar.parentElement===column)return;
    removeToolbar();
    toolbar=document.createElement("div");
    toolbar.setAttribute("data-xrh-notification-filter","");
    toolbar.style.cssText="display:flex;align-items:center;gap:8px;padding:8px 12px;font-size:13px;color:inherit";
    const label=document.createElement("label"); label.textContent="通知筛选 ";
    const select=document.createElement("select");
    select.setAttribute("aria-label","通知筛选");
    select.style.cssText="font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:8px;padding:4px";
    for(const [value,text] of [["all","全部"],["reply","可回复"],["pending","可回复 · 待处理"],["done","可回复 · 已处理"],["like","点赞"],["follow","关注"],["repost","转发"]]){
      const option=document.createElement("option");option.value=value;option.textContent=text;select.append(option);
    }
    select.value=selected;
    select.addEventListener("change",e=>{if(e.isTrusted){selected=select.value;schedule();}});
    label.append(select);toolbar.append(label);
    const note=document.createElement("span");note.textContent="未识别通知保留";note.style.opacity=".65";toolbar.append(note);
    const style=document.createElement("style");
    style.textContent='[data-xrh-notification-filtered]{display:none!important}';
    toolbar.append(style);column.prepend(toolbar);
  }
  function applyFilters(column){
    const next=new Set();
    for(const article of column.querySelectorAll(rowSelector)){
      if(article.parentElement?.closest("article")||!visible(article))continue;
      const entry=mounted.get(article);
      const paths=[...article.querySelectorAll("svg path[d]")].filter(n=>n.closest("article")===article);
      const kind=entry?"reply":article.matches('article[data-testid="notification"]')?classifyIcon(paths[0]?.getAttribute("d")):"unknown";
      if(shouldHide(selected,kind,entry?.handled)&&!article.contains(document.activeElement))next.add(article);
    }
    for(const node of filtered)if(!next.has(node))node.removeAttribute(filterMarker);
    for(const node of next)if(!filtered.has(node))node.setAttribute(filterMarker,"");
    filtered.clear();for(const node of next)filtered.add(node);
  }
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
    const original = document.createElement("button");
    original.type="button";original.textContent="查看原帖";original.style.cssText="font:inherit;color:inherit;background:transparent;border:0;cursor:pointer;text-decoration:underline";
    original.addEventListener("click",e=>{if(e.isTrusted&&live())location.assign(t.url);});
    const done = document.createElement("button");
    done.type = "button"; done.textContent = "读取状态…"; done.disabled = true;
    done.style.cssText = "font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:12px;padding:3px 9px;cursor:pointer";
    bar.append(hint,original,done);
    // Keep extension actions from triggering the parent notification navigation.
    for (const event of ["click","pointerdown","keydown"]) bar.addEventListener(event,e=>e.stopPropagation());
    const entry = {bar,key:t.key,url:t.url,control:t.control,handled:null};
    mounted.set(article,entry); article.append(bar);
    let handled = false;
    function live() { const now = target(article); return mounted.get(article) === entry && bar.isConnected && now?.key === t.key && now.url === t.url; }
    function render() { entry.handled=handled; done.textContent = handled ? "已处理 · 撤销" : "标记已处理"; done.setAttribute("aria-pressed",String(handled)); schedule(); }
    entry.refresh = value=>{if(live()){handled=value===true;render();}};
    try {
      handled = (await chrome.storage.local.get(t.key))[t.key] === true;
      if (!live()) return;
      render(); done.disabled = false;
    } catch { if (live()) done.textContent = "状态不可用"; }
    done.addEventListener("click",async e=>{
      if (!e.isTrusted || !live() || done.disabled) return;
      done.disabled = true;
      try {
        const next=!handled;
        if (!next) await chrome.storage.local.remove(t.key);
        else await chrome.storage.local.set({[t.key]:true});
        if (live()) { handled = next; render(); }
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
    if (!route()) {removeToolbar();selected="all";pageKey="";viewerKey="";return;}
    const viewer=account();
    if (!viewer){removeToolbar();return;}
    if(pageKey!==location.pathname||viewerKey!==viewer){selected="all";removeToolbar();pageKey=location.pathname;viewerKey=viewer;}
    const columns = [...document.querySelectorAll('main [data-testid="primaryColumn"]')].filter(visible);
    if (columns.length !== 1) {removeToolbar();return;}
    mountToolbar(columns[0]);
    for (const article of columns[0].querySelectorAll(rowSelector)) {
      if (mounted.has(article)) continue;
      const t = target(article);
      if (t) void mount(article,t);
    }
    applyFilters(columns[0]);
  }
  function schedule() { if (timer === null) timer = setTimeout(scan,80); }
  // Other tabs and duplicate notifications reflect the same local state.
  const changed=(changes,area)=>{
    if(area!=="local")return;
    for(const entry of mounted.values())if(Object.hasOwn(changes,entry.key))entry.refresh?.(changes[entry.key].newValue);
  };
  chrome.storage.onChanged.addListener(changed);
  const observer = new MutationObserver(()=>{if(route()||mounted.size||toolbar)schedule();});
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["href","data-testid","data-engagement-action","aria-hidden","hidden","inert"]});
  window.addEventListener("popstate",schedule);
  window.addEventListener("pagehide",()=>{observer.disconnect();if(timer!==null)clearTimeout(timer);for(const article of mounted.keys())remove(article);removeToolbar();chrome.storage.onChanged.removeListener(changed);},{once:true});
  schedule();
})();
