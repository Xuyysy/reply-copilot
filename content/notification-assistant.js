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
  // Control Panel for Twitter's native SVG type mapping, deliberately only
  // for non-reply notification cards. Unknown icons remain visible.
  const iconTypes = [
    ["M20.884 13.19c-1.351 2.48-4.00","like"],
    ["M17.863 13.44c1.477 1.58 2.366","follow"],
    ["M4.75 3.79l4.603 4.3-1.706 1.8","repost"]
  ];
  // Control Panel for Twitter getTimelineItemType (script.js:13397).
  function classifyModernIcon(icon) {
    switch(icon){case "icon-person-fill":return "follow";case "icon-repost-fill":return "repost";case "icon-heart-fill":return "like";default:return "unknown";}
  }
  function modernIcon(root) {return root.matches('[data-icon]')?root:root.querySelector('[data-icon]');}
  function classifyIcon(path) {
    return iconTypes.find(([prefix])=>typeof path==="string"&&path.startsWith(prefix))?.[1] || "unknown";
  }
  // Adapt Control Panel's icon mapping with independently scoped notification
  // heading evidence. Never classify by arbitrary tweet text or action icons.
  function classifyHeading(raw) {
    // X groups event actors: e.g. "and 6 others liked your post·".
    const value=String(raw||"").normalize("NFKC").trim()
      .replace(/^and\s+\d+\s+others?\s+/i,"").replace(/\s*[·•]\s*$/,"").trim();
    if(/^(?:liked (?:your (?:post|reply|tweet)|\d+ of your (?:posts|tweets))|赞了你的(?:帖子|推文|回复)|喜歡了你的(?:貼文|回覆)|あなたの(?:ポスト|返信)をいいねしました)$/i.test(value))return "like";
    if(/^(?:followed you|关注了你|關注了你|あなたをフォローしました)$/i.test(value))return "follow";
    if(/^(?:(?:reposted|retweeted) (?:your (?:post|reply|tweet)|\d+ of your (?:posts|tweets))|转发了你的(?:帖子|推文|回复)|轉發了你的(?:貼文|回覆)|あなたの(?:ポスト|返信)をリポストしました)$/i.test(value))return "repost";
    return "unknown";
  }
  function consensus(kinds) {
    const known=new Set(kinds.filter(k=>k!=="unknown"));
    return known.size===1?[...known][0]:"unknown";
  }
  // A zero native reply count proves no visible replies at observation time.
  // Positive counts do NOT identify their authors. Missing count isn't zero.
  // Following the existing insights metrics parser, accept only explicit,
  // unambiguous native count labels (no rounded counts or draft status).
  function replyEvidence(label) {
    const value=String(label||"").normalize("NFKC").trim();
    const m=value.match(/^(\d+)\s*(?:repl(?:y|ies)|回复|回覆|件の返信|返信)(?:[.。,\s]+(?:reply|回复|回覆|返信))?$/i);
    if(!m)return "unknown";
    return /^0+$/.test(m[1])?"unreplied":"unknown";
  }
  function shouldHide(filter,kind,status) {
    if(filter==="all")return false;
    if(filter==="unreplied")return kind!=="reply"||status!=="unreplied";
    return kind!==filter;
  }
  const choices = new Set(["all","unreplied","like","follow","repost"]);
  function createSelection(tabStore) {
    const values=new Map();
    const key=(viewer,path)=>"xrh.notification.filter.v1:"+viewer+":"+path;
    return {get(viewer,path){
      if(!viewer)return "all";
      const k=key(viewer,path);
      if(values.has(k))return values.get(k);
      let saved;try{saved=tabStore?.getItem(k);}catch{}
      const value=choices.has(saved)?saved:"all";
      values.set(k,value);return value;
    },set(viewer,path,value){
      if(!viewer||!choices.has(value))return;
      const k=key(viewer,path);values.set(k,value);
      try{tabStore?.setItem(k,value);}catch{}
    }};
  }
  api.notificationFilters = Object.freeze({classifyIcon,classifyModernIcon,classifyHeading,consensus,replyEvidence,shouldHide,createSelection,headerNode,modernIcon,outerNotificationRow});
  const rowSelector = '[data-testid="notification"],article[data-testid="tweet"],article:has([data-engagement-action="reply"])';
  const wrapperSelector='li[data-index], [data-testid="cellInnerDiv"]';
  function outerNotificationRow(node,column) {
    let row=node;
    // X can nest a virtualized cell inside another cell. Choose the outermost
    // per-notification wrapper inside this column so both layers are not
    // discarded as nested duplicates.
    for(let n=node;n&&n!==column;n=n.parentElement)if(n.matches?.(wrapperSelector))row=n;
    return row;
  }
  function notificationRows(column) {
    const rows=new Map();
    for(const node of column.querySelectorAll(wrapperSelector+','+rowSelector)){
      const row=outerNotificationRow(node,column);
      if(!column.contains(row)||rows.has(row)||!visible(row)||row.closest('[data-testid="sidebarColumn"],[role="dialog"]'))continue;
      const articles=[...row.querySelectorAll('article')].filter(a=>!a.parentElement?.closest('article'));
      if(row.matches('article'))articles.unshift(row);
      const summary=row.matches('[data-testid="notification"]')?row:row.querySelector('[data-testid="notification"]');
      const modernRoot=row.matches('li[data-index]')&&row.children.length===1?row.children[0]:row;
      const modern=row.matches('li[data-index]')?modernIcon(modernRoot):null;
      if(!summary&&!articles.length&&classifyModernIcon(modern?.getAttribute("data-icon"))==="unknown")continue;
      rows.set(row,{summary,articles,modern,modernRoot});
    }
    return [...rows];
  }
  const route = () => /^\/notifications(?:\/(?:mentions|priority|verified))?\/?$/.test(location.pathname);
  const visible = node => node && !node.closest('[hidden],[inert],[aria-hidden="true"],[role="dialog"]');
  const account = () => {
    // Match existing account insights viewer resolution, preferring native
    // testid over localized fallback. Conflicting identities fail closed.
    const read=links=>{
      const names=new Set();
      for(const link of links.filter(visible))try{
        const url=new URL(link.href,location.href);
        if(url.origin===location.origin&&/^\/[A-Za-z0-9_]{1,15}\/?$/.test(url.pathname))names.add(url.pathname.split("/")[1].toLowerCase());
      }catch{}
      return names;
    };
    const native=read([...document.querySelectorAll('a[data-testid="AppTabBar_Profile_Link"][href]')]);
    if(native.size)return native.size===1?[...native][0]:null;
    const labels=new Set(["profile","个人资料","個人資料","プロフィール"]);
    const fallback=read([...document.querySelectorAll('nav a[aria-label][href]')].filter(a=>labels.has((a.getAttribute("aria-label")||"").normalize("NFKC").trim().toLowerCase())));
    return fallback.size===1?[...fallback][0]:null;
  };
  const owned = (article, node) => node.closest("article") === article && !api.postExtractor.isQuoteContent(node, article);
  // Limit the ancestor check to the notification itself. X may put
  // role=button on an entire notification summary or row; treating that
  // outer click target as an engagement button drops valid notifications.
  function headerNode(node,root) {
    if(!root.contains(node))return false;
    const blocked='article,button,[role="button"],a,[data-engagement-action],[data-testid="tweetText"],[data-testid="User-Name"],[data-testid="UserName"],[data-testid="quoteTweet"],[data-slot="embedded-tweet-frame"],[data-testid^="card."]';
    for(let n=node;n&&n!==root;n=n.parentElement)if(n.matches(blocked))return false;
    return true;
  }
  function nativeKind(row,{summary,modern,modernRoot}) {
    // Match upstream: summary event icon precedes actors/preview. A tweet
    // action toolbar is not a notification event.
    if(modern&&headerNode(modern,summary?.contains(modern)?summary:modernRoot)&&
       !modern.closest('article [data-engagement-action],article [data-testid="tweetText"]')&&
       (!modern.closest('article')||modern.closest('article')===summary)){
      const k=classifyModernIcon(modern.getAttribute("data-icon"));
      if(k!=="unknown")return k;
    }
    if(!summary)return "unknown";
    const icons=[...summary.querySelectorAll('svg path[d]')].filter(n=>headerNode(n,summary));
    const headings=[...summary.querySelectorAll('span')].filter(n=>headerNode(n,summary)&&n.children.length===0);
    return consensus([...icons.map(n=>classifyIcon(n.getAttribute("d"))),...headings.map(n=>classifyHeading(n.textContent))]);
  }
  function target(article, viewer) {
    if (!route() || !visible(article) || article.parentElement?.closest("article")) return null;
    if (!viewer) return null;
    const post = api.postExtractor.extractPost(article);
    if (!post.ok || !/^\d+$/.test(post.statusId) || !post.sourceUrl) return null;
    const url = new URL(post.sourceUrl, location.href);
    if (url.origin !== location.origin || !/^\/[A-Za-z0-9_]{1,15}\/status\/\d+\/?$/.test(url.pathname) || url.pathname.split("/")[3] !== post.statusId) return null;
    const controls = [...article.querySelectorAll('button,[role="button"],a')].filter(n => owned(article,n) && visible(n) && api.replyDetector.isReplyControl(n) && !n.disabled && n.getAttribute("aria-disabled") !== "true");
    if (controls.length !== 1) return null;
    const control=controls[0];
    // Do not mistake an embedded post or self-authored tweet for a notification.
    if(url.pathname.split("/")[1].toLowerCase()===viewer)return null;
    if(control.localName==="a"&&api.replyDetector.replyTargetId(control)!==post.statusId)return null;
    const explicit=control.getAttribute("data-testid")==="reply"||control.closest('[data-engagement-action="reply"]');
    const evidence=explicit?replyEvidence(control.getAttribute("aria-label")):"unknown";
    // Actual native Reply remains the only AI activation.
    return {evidence};
  }
  const filtered = new Set();
  let toolbar=null, selected="all", pageKey="", viewerKey="";
  // Only the selected filter enum is stored per tab, viewer and native route.
  let tabStore;try{tabStore=window.sessionStorage;}catch{}
  const selections=createSelection(tabStore);
  const filterMarker="data-xrh-notification-filtered";
  function clearFiltered(){for(const node of filtered)node.removeAttribute(filterMarker);filtered.clear();}
  function removeToolbar(){toolbar?.remove();toolbar=null;clearFiltered();}
  function mountToolbar(column){
    if(toolbar?.isConnected&&toolbar.parentElement===column)return;
    removeToolbar();
    toolbar=document.createElement("div");
    toolbar.setAttribute("data-xrh-notification-filter","");
    toolbar.setAttribute("role","group");
    toolbar.setAttribute("aria-label","通知筛选");
    const style=document.createElement("style");
    style.textContent=`
      [data-xrh-notification-filter]{padding:8px 12px 6px;border-bottom:1px solid rgba(127,127,127,.18);color:inherit;font-family:inherit}
      [data-xrh-notification-tabs]{display:flex;align-items:center;gap:6px;overflow-x:auto;scrollbar-width:none}
      [data-xrh-notification-tabs] button{flex:1 0 auto;appearance:none;border:0;border-radius:999px;background:transparent;color:inherit;font:inherit;line-height:1.3;font-size:13px;font-weight:600;padding:9px 10px;cursor:pointer;white-space:nowrap}
      [data-xrh-notification-tabs] button[aria-pressed=true]{background:#1d9bf0;color:white}
      [data-xrh-notification-tabs] button:hover:not([aria-pressed=true]){background:rgba(127,127,127,.13)}
      [data-xrh-notification-tabs] button:focus-visible{outline:2px solid #1d9bf0;outline-offset:2px}
      [data-xrh-notification-summary]{margin:6px 4px 2px;font-size:11px;opacity:.72;line-height:1.5}
      [data-xrh-notification-filtered]:not(li[data-index]){display:none!important}
      /* Control Panel for Twitter: keep the virtualizer's measurement target
         mounted, collapse its content, and never report a zero row height. */
      li[data-index][data-xrh-notification-filtered]{height:1px!important;min-height:1px!important;max-height:1px!important;overflow:hidden!important}
      li[data-index][data-xrh-notification-filtered] > *{display:none!important}
    `;
    const tabs=document.createElement("div");tabs.setAttribute("data-xrh-notification-tabs","");
    for(const [value,label] of [["all","全部"],["unreplied","未回复"],["like","点赞"],["follow","关注"],["repost","转发"]]){
      const button=document.createElement("button");button.type="button";button.textContent=label;button.dataset.filter=value;button.setAttribute("aria-pressed",String(value===selected));
      button.addEventListener("click",e=>{if(!e.isTrusted)return;e.stopPropagation();selected=value;selections.set(viewerKey,pageKey,value);for(const b of tabs.querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.dataset.filter===selected));schedule();});
      tabs.append(button);
    }
    const summary=document.createElement("div");summary.setAttribute("data-xrh-notification-summary","");summary.setAttribute("aria-live","polite");
    toolbar.append(style,tabs,summary);column.prepend(toolbar);
  }
  function applyFilters(column,viewer){
    const next=new Set();let matched=0,uncertain=0,unknownKind=0;
    for(const [row,facts] of notificationRows(column)){
      const native=nativeKind(row,facts);
      const entry=native==="unknown"&&facts.articles.length===1?target(facts.articles[0],viewer):null;
      const kind=entry?"reply":native;
      const status=entry?.evidence||"unknown";
      if(kind==="reply"&&status==="unknown")uncertain++;
      if(kind==="unknown")unknownKind++;
      if(shouldHide(selected,kind,status)&&!row.contains(document.activeElement))next.add(row);
      else if(!shouldHide(selected,kind,status))matched++;
    }
    for(const node of filtered)if(!next.has(node))node.removeAttribute(filterMarker);
    for(const node of next)if(!node.hasAttribute(filterMarker))node.setAttribute(filterMarker,"");
    filtered.clear();for(const node of next)filtered.add(node);
    const summary=toolbar?.querySelector("[data-xrh-notification-summary]");
    const message=selected==="unreplied"?"当前已加载：零回复 "+matched+" 条"+(uncertain?" · "+uncertain+" 条状态未知，请查看全部":""):"当前已加载："+matched+" 条"+(selected==="all"&&unknownKind?" · "+unknownKind+" 条未分类":"");
    const display=message+(selected!=="all"&&matched===0?" · 暂无匹配，切换全部或继续浏览":"");
    if(summary&&summary.textContent!==display)summary.textContent=display;
  }
  let timer = null;
  function scan() {
    timer = null;
    if (!route()) {removeToolbar();return;}
    const viewer=account();
    if (!viewer){
      // Native modal transitions can temporarily hide the navigation tree.
      // Do not tear down and reapply filters while a reply is being edited.
      if(document.querySelector('[role="dialog"]'))return;
      removeToolbar();return;
    }
    if(pageKey!==location.pathname||viewerKey!==viewer){removeToolbar();pageKey=location.pathname;viewerKey=viewer;selected=selections.get(viewer,pageKey);}
    const columns = [...document.querySelectorAll('main [data-testid="primaryColumn"]')].filter(visible);
    if (columns.length !== 1) {
      if(document.querySelector('[role="dialog"]'))return;
      removeToolbar();return;
    }
    mountToolbar(columns[0]);
    applyFilters(columns[0],viewer);
  }
  function schedule() { if (timer === null) timer = setTimeout(scan,80); }
  // Do not rescan because our own counters/buttons changed. Observe actual
  // native notification mutations, not the extension's summary writes.
  const observer = new MutationObserver(records=>{
    if(!(route()||toolbar))return;
    if(records.some(r=>!toolbar?.contains(r.target)))schedule();
  });
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["href","data-testid","data-index","data-icon","data-engagement-action","aria-label","aria-hidden","hidden","inert","d"]});
  window.addEventListener("popstate",schedule);
  document.addEventListener("focusout",()=>{if(route())schedule();});
  window.addEventListener("pagehide",()=>{observer.disconnect();if(timer!==null)clearTimeout(timer);removeToolbar();},{once:true});
  schedule();
})();
