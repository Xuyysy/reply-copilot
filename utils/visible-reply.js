// Shared UI-only evidence. A DOM write alone is not display evidence.
(()=>{
 function visible(node){
  if(!node?.isConnected||document.visibilityState!=='visible'||!node.getBoundingClientRect)return false;
  const box=node.getBoundingClientRect();
  let left=Math.max(0,box.left),top=Math.max(0,box.top),right=Math.min(innerWidth,box.right),bottom=Math.min(innerHeight,box.bottom);
  for(let p=node;p;p=p.parentElement||p.getRootNode?.().host){
   const style=getComputedStyle(p);
   if(p.hidden||style.display==='none'||style.visibility!=='visible'||Number(style.opacity)===0)return false;
   if(p!==node&&/hidden|clip|scroll|auto/.test(style.overflowX+' '+style.overflowY)){
    const r=p.getBoundingClientRect();
    if(/hidden|clip|scroll|auto/.test(style.overflowX)){left=Math.max(left,r.left);right=Math.min(right,r.right);}
    if(/hidden|clip|scroll|auto/.test(style.overflowY)){top=Math.max(top,r.top);bottom=Math.min(bottom,r.bottom);}
   }
  }
  return right>left&&bottom>top;
 }
 function afterPaint(check){
  return new Promise(resolve=>{
   let first,second,timer,done=false;
   const finish=value=>{if(done)return;done=true;clearTimeout(timer);if(first!=null)cancelAnimationFrame(first);if(second!=null)cancelAnimationFrame(second);resolve(value)};
   timer=setTimeout(()=>finish(false),350);
   if(document.visibilityState!=='visible'){finish(false);return;}
   first=requestAnimationFrame(()=>{
    first=null;
    try{if(!check()){finish(false);return;}}catch{finish(false);return;}
    second=requestAnimationFrame(()=>{second=null;try{finish(Boolean(check()))}catch{finish(false)}});
   });
  });
 }
 globalThis.ReplyCopilotVisibleReply=Object.freeze({visible,afterPaint});
})();
