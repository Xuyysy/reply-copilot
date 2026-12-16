(() => {
  // Read only an explicitly selected notification reply's direct parent, from
  // the page's already-loaded Tweet records. No X request, prefetch, global
  // cache scan, credentials, history, or storage.
  if (window.top !== window || !/^https:\/\/(?:www\.)?(?:x\.com|twitter\.com)$/.test(location.origin)) return;
  const eventName = "xrh-notification-parent-request-v1";
  const answerName = "xrh-notification-parent-result-v1";
  const id = v => typeof v === "string" && /^\d{1,25}$/.test(v) ? v : null;
  const handle = v => typeof v === "string" && /^[A-Za-z0-9_]{1,15}$/.test(v) ? v.toLowerCase() : null;
  const agree = (...values) => {
    const known = new Set(values.filter(v => v != null));
    return known.size === 1 ? [...known][0] : null;
  };
  const readProp = (el, prefix) => {
    const k = el && Object.getOwnPropertyNames(el).find(k => k.startsWith(prefix));
    return k ? Object.getOwnPropertyDescriptor(el, k)?.value : null;
  };
  // Read the exact child and its explicit immediate parent; never guess from
  // conversation_id, quote IDs, neighboring posts or @mentions.
  function directParent(read, childId) {
    const child = read(childId);
    if (!child || child.id !== childId || !child.parentId || child.parentId === childId) return null;
    const parent = read(child.parentId);
    if (!parent) return {statusId:child.parentId,text:""};
    if (parent.id !== child.parentId) return null;
    const text = typeof parent.text === "string" ? parent.text.trim().slice(0,1200) : "";
    return {statusId:parent.id,text};
  }
  function relayRead(src, tid) {
    const r = src.get(btoa("Tweet:"+tid));
    if (!r) return null;
    if (r.__typename !== "Tweet" || id(r.rest_id) !== tid) return {id:null,parentId:null,text:null};
    const linked = v => typeof v?.__ref === "string" ? src.get(v.__ref) : v;
    const legacy = linked(r.legacy);
    if (legacy?.id_str != null && id(legacy.id_str) !== tid) return null;
    const parentId = agree(id(legacy?.in_reply_to_status_id_str),id(r.in_reply_to_status_id_str));
    const text = [legacy?.full_text,r.full_text,legacy?.text,r.text].find(v=>typeof v==="string"&&v.trim());
    return {id:tid,parentId,text};
  }
  function reduxRead(rows,tid) {
    const r = rows?.[tid];
    if (!r) return null;
    if (id(r.id_str) !== tid) return {id:null,parentId:null,text:null};
    return {id:tid,parentId:id(r.in_reply_to_status_id_str),text:typeof r.full_text==="string"?r.full_text:typeof r.text==="string"?r.text:null};
  }
  const viewer = () => {
    const names = new Set();
    for (const a of document.querySelectorAll('a[data-testid="AppTabBar_Profile_Link"][href],nav a[aria-label][href]')) {
      if (a.closest('[hidden],[inert],[aria-hidden="true"]')) continue;
      if (!a.matches('[data-testid="AppTabBar_Profile_Link"]') && !["profile","个人资料","個人資料","プロフィール"].includes((a.getAttribute("aria-label")||"").normalize("NFKC").trim().toLowerCase())) continue;
      try {const u=new URL(a.href,location.href);if(u.origin===location.origin&&/^\/[A-Za-z0-9_]{1,15}\/?$/.test(u.pathname)) names.add(handle(u.pathname.split("/")[1]));} catch {}
    }
    return names.size===1?[...names][0]:null;
  };
  function selectParent(article,childId,who) {
    // Reuse the bounded router-provider path from the existing insights bridge,
    // but this is a separate selected-post-only text path, not a metrics query.
    const seen=new Set(),roots=[],readers=new Set();
    const found=[];
    function inspect(props) {
      for (const router of [props?.router,props?.value]) {
        const c=router?.options?.context;
        if(handle(c?.viewerScreenName)!==who)continue;
        const src=c.relayEnvironment?.getStore?.()?.getSource?.();
        if(typeof src?.get!=="function"||readers.has(src))continue;
        readers.add(src); const value=directParent(tid=>relayRead(src,tid),childId);
        if(value)found.push(value);
      }
      const store=props?.store;
      if(typeof store?.getState==="function"&&!readers.has(store)){
        readers.add(store);
        const state=store.getState(),bag=state?.entities;
        const uid=id(state?.session?.user_id),users=bag?.users?.entities??bag?.users;
        if(uid&&handle(users?.[uid]?.screen_name)===who){
          const value=directParent(tid=>reduxRead(bag?.tweets?.entities??bag?.tweets,tid),childId);
          if(value)found.push(value);
        }
      }
    }
    for(const el of [article,document.querySelector("main"),document.querySelector("#react-root")?.firstElementChild,document]){
      try{inspect(readProp(el,"__reactProps$"));}catch{}
      let f=readProp(el,"__reactFiber$")||readProp(el,"__reactContainer$");
      for(let n=0;n<64&&f&&!seen.has(f);n++,f=f.return){
        seen.add(f);try{inspect(f.memoizedProps);}catch{}
        if(f.stateNode?.current)roots.push(f.stateNode.current);
        if(!f.return)roots.push(f);
      }
    }
    // Some modern providers are mounted above the direct feed path after a
    // full reload. Only look for named providers, with a hard traversal bound.
    if(!found.length){
      const queued=new Set(roots),queue=[...queued];
      for(let i=0;i<256&&i<queue.length;i++){
        const f=queue[i];if(!f)continue;
        try{inspect(f.memoizedProps);}catch{}
        for(const next of [f.child,f.sibling])if(next&&!queued.has(next)&&queue.length<256){queued.add(next);queue.push(next);}
        if(found.length)break;
      }
    }
    if(!found.length||!found.every(p=>p.statusId===found[0].statusId))return null;
    const texts=new Set(found.map(p=>p.text).filter(Boolean));
    if(texts.size>1)return null;
    return {statusId:found[0].statusId,text:texts.size?[...texts][0]:""};
  }
  document.addEventListener(eventName,e=>{
    if(!/^\/notifications(?:\/(?:mentions|priority|verified))?\/?$/.test(location.pathname))return;
    const article=e.target,m=e.detail;
    if(!article?.matches?.("article")||!article.isConnected||article.parentElement?.closest("article")||
       !article.closest('main [data-testid="primaryColumn"]')||article.closest('[role="dialog"],[hidden],[inert],[aria-hidden="true"]')||
       !id(m?.childId)||typeof m.nonce!=="string"||m.nonce.length>80)return;
    try{
      const who=viewer();if(!who)return;
      const parent=selectParent(article,m.childId,who);
      if(!parent||viewer()!==who)return;
      article.dispatchEvent(new CustomEvent(answerName,{detail:{nonce:m.nonce,childId:m.childId,parent}}));
    }catch{}
  },true);
})();
