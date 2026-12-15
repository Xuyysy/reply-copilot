(() => {
  // Adapted with permission from Control Panel for Twitter:
  // https://github.com/insin/control-panel-for-twitter/blob/fc26ba226b3e86b2d8ba341dc796698f4c02a014/script.js#L13800
  // Only synchronize mounted notification row geometry. No network, account
  // records, messages, storage, privileged bridge, or application data access.
  if (window.top!==window) return;
  const marker="data-xrh-notification-filtered";
  const route=()=>/^\/notifications(?:\/(?:mentions|priority|verified))?\/?$/.test(location.pathname);
  const previous=new Map();
  const attempted=new WeakMap();
  let frame=null;
  function virtualizerFor(list){
    const key=Object.keys(list).find(k=>k.startsWith("__reactFiber$"));
    for(let fiber=list[key],depth=0;fiber&&depth<50;fiber=fiber.return,depth++){
      const v=fiber.memoizedProps?.virtualizer;
      if(typeof v?.resizeItem==="function"&&typeof v.options?.getItemKey==="function"&&typeof v.itemSizeCache?.get==="function")return v;
    }
    return null;
  }
  function sync(list,old){
    const rows=Array.from(list.children).filter(n=>n.matches("li[data-index]"));
    const hidden=new Set(rows.filter(n=>n.hasAttribute(marker)));
    const v=virtualizerFor(list);
    if(!v||v.options.horizontal||!list.isConnected)return new Set([...hidden,...old].filter(n=>n.parentElement===list));
    const updates=[];
    for(const row of rows){
      if(!hidden.has(row)&&!old.has(row))continue;
      const index=Number(row.getAttribute("data-index"));
      if(!Number.isInteger(index)||index<0||index>=v.options.count)continue;
      const height=row.offsetHeight;
      if(!(height>0))continue;
      const key=v.options.getItemKey(index),cached=v.itemSizeCache.get(key);
      if(cached===height){attempted.delete(row);continue;}
      const last=attempted.get(row);
      // React can notify while a previous resize is still pending; don't
      // enqueue the same unchanged measurement again on every render.
      if(last?.v===v&&last.index===index&&last.key===key&&last.height===height&&last.cached===cached)continue;
      updates.push({row,index,key,height,cached});
    }
    for(const u of updates){
      if(!list.isConnected)break;
      if(u.row.parentElement!==list||Number(u.row.getAttribute("data-index"))!==u.index||v.options.getItemKey(u.index)!==u.key)continue;
      attempted.set(u.row,{v,index:u.index,key:u.key,height:u.height,cached:u.cached});
      try{v.resizeItem(u.index,u.height);}catch{attempted.delete(u.row);}
    }
    // Keep a pending restored row until the original size is acknowledged.
    for(const row of old){
      if(row.parentElement!==list||hidden.has(row))continue;
      const i=Number(row.getAttribute("data-index"));
      if(Number.isInteger(i)&&i>=0&&i<v.options.count&&row.offsetHeight>0&&v.itemSizeCache.get(v.options.getItemKey(i))!==row.offsetHeight)hidden.add(row);
    }
    return hidden;
  }
  function scan(){
    frame=null;
    const lists=new Set(previous.keys());
    if(route()){
      for(const row of document.querySelectorAll('main [data-testid="primaryColumn"] li[data-index]['+marker+']')){
        if(row.parentElement?.matches("ul"))lists.add(row.parentElement);
      }
    }
    for(const list of lists){
      if(!list.isConnected){previous.delete(list);continue;}
      try{
        const next=sync(list,previous.get(list)||new Set());
        if(next.size)previous.set(list,next);else previous.delete(list);
      }catch{previous.delete(list);}
    }
  }
  function schedule(){if(frame===null)frame=requestAnimationFrame(scan);}
  const observer=new MutationObserver(records=>{
    if((route()||previous.size)&&records.some(r=>r.type==="attributes"||previous.size||r.target.closest?.('main [data-testid="primaryColumn"]')))schedule();
  });
  observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:[marker,"data-index"]});
  window.addEventListener("pagehide",()=>{observer.disconnect();if(frame!==null)cancelAnimationFrame(frame);previous.clear();},{once:true});
  schedule();
})();
