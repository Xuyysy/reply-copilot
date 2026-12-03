// Explicit field allowlist for shareable structure-only diagnostics.
// Never copy DOM attributes, URLs, arbitrary nested objects or exception messages.
const enumOf=(v,values)=>values.includes(v)?v:'unknown';
const bool=v=>typeof v==='boolean'?v:null;
const int=(v,max=100)=>Number.isInteger(v)&&v>=0&&v<=max?v:null;
const arr=(v,max,fn)=>Array.isArray(v)?v.slice(0,max).map(fn):[];
const fields=(obj,keys,fn)=>Object.fromEntries(keys.map(k=>[k,fn(obj?.[k])]));
const tag=['none','other','button','a','div','span','svg','path','article','section','main','dialog','textarea','input','p','g','use','form','img','video','label'];
const role=['none','other','button','link','group','dialog','textbox','article','presentation','menu','menuitem','region','main'];
const testId=['none','other','reply','tweet','tweetText','tweetTextarea_0','tweetTextarea_1','tweetButton','tweetButtonInline','User-Name','cellInnerDiv','primaryColumn','layers','sheetDialog','confirmationSheetDialog','toolBar','tweetPhoto','videoPlayer','videoComponent','quoteTweet','card.wrapper','like','retweet','unretweet','unlike','bookmark','caret'];
function node(o){return o&&typeof o==='object'?{tag:enumOf(o.tag,tag),role:enumOf(o.role,role),testId:enumOf(o.testId,testId),ariaLabelPresent:bool(o.ariaLabelPresent),editable:bool(o.editable),
 engagementAction:enumOf(o.engagementAction,['none','other','reply','retweet','like','bookmark','share','generic']),
 slot:enumOf(o.slot,['none','other','embedded-tweet-frame','xds-modal-surface','xds-button']),
 ...fields(o,['permalinkWrapper','baseUiPortal','readOnly','disabled','insideInert'],bool)}:null;}
function post(o){return {...fields(o,['article','tweetContainer','identityVerified','mainTextPresent','quoteTextPresent','modernAdapter','modernIdentityConflict','modernWrapperPresent'],bool),...fields(o,['textNodes','timeNodes','statusLinks','mediaNodes','modernBodyNodes','modernCanonicalLinks','modernQuoteFrames'],int)};}
const structuralAttrs=['data-testid','data-engagement-action','data-slot','data-href','data-base-ui-portal','data-post-avatar','data-state','data-app-version','data-open','data-disabled','aria-label','aria-labelledby','aria-describedby','aria-modal','aria-hidden','aria-controls','aria-expanded','aria-pressed','aria-disabled','role','href','contenteditable','tabindex','dir','type','name','id','class','placeholder','disabled','readonly','required','maxlength','hidden','inert','autocomplete','form','open','data-lexical-editor','data-slate-editor','data-placeholder','data-focus-guard','data-media-upload-dropzone','data-textarea-autogrow','data-base-ui-tooltip-trigger','aria-multiline','aria-autocomplete','aria-readonly','data-modal-slot-surface'];
const structuralClasses=['group/post','whitespace-pre-wrap','x-middot-group','sr-only','flex','grid','relative','absolute','fixed','overflow-hidden','overflow-auto','pointer-events-none','ProseMirror','DraftEditor-root','public-DraftEditor-content','text-transparent','text-transparent!','field-sizing-content','wrap-anywhere'];
const knownOnly=(values,allow)=>[...new Set(arr(values,allow.length,v=>allow.includes(v)?v:null).filter(Boolean))];
const linkKinds=['none','fragment','status','status_media','compose','single_segment','x_other','external','other'];
function structuralNode(o){return o&&typeof o==='object'?{
 parentIndex:int(o.parentIndex,47),tag:enumOf(o.tag,tag),role:enumOf(o.role,role),testId:enumOf(o.testId,testId),
 engagementAction:enumOf(o.engagementAction,['none','other','reply','retweet','like','bookmark','share','generic']),
 slot:enumOf(o.slot,['none','other','embedded-tweet-frame','xds-modal-surface','xds-button']),
 flags:knownOnly(o.flags,structuralAttrs),classes:knownOnly(o.classes,structuralClasses),
 labelKind:enumOf(o.labelKind,['none','reply','reply_context','reply_count','post','close','search','other']),
 hrefKind:enumOf(o.hrefKind,linkKinds),dataHrefKind:enumOf(o.dataHrefKind,linkKinds),
 ...fields(o,['childCount','otherAttributeCount','classCount'],int),
 ...fields(o,['editable','focused','openShadow','hasTextChild','insideInert'],bool)}:null;}
function tree(o){return o&&typeof o==='object'?{nodes:arr(o.nodes,48,structuralNode),truncated:bool(o.truncated)}:null;}
function detail(o){return {label:enumOf(o?.label,['300ms','1500ms','finish']),atMs:int(o?.atMs,60000),
 dialogTrees:arr(o?.dialogTrees,2,tree),focusPath:arr(o?.focusPath,12,structuralNode),
 editorPaths:arr(o?.editorPaths,3,p=>arr(p,8,structuralNode))};}
function gesture(o){return o&&typeof o==='object'?{target:node(o.target),nearestControl:node(o.nearestControl),ancestors:arr(o.ancestors,8,node),rule:enumOf(o.rule,['testid','label','engagement','unrecognized']),...fields(o,['replyTestIdAncestor','outerRecognized','insideDialog'],bool),post:post(o.post),controlPath:arr(o.controlPath,12,structuralNode),composedPath:arr(o.composedPath,12,structuralNode),postTree:tree(o.postTree)}:null;}
// Conservative layout classification. The new root/bundle marker alone or
// a lone textarea is not proof. Mixed snapshots preserve both signatures.
export function classifyLayout(o){
 const present=k=>Number.isInteger(o?.[k])&&o[k]>0;
 const legacy=present('tweetContainers')||present('standardReplyControls')||present('legacyBodyNodes');
 const modernRoot=o?.modernAppMarker===true||o?.modernBundlePresent===true;
 const modernPost=present('modernPostWrappers')||present('modernCanonicalLinks');
 const modernAction=present('modernReplyControls');
 const modernBody=present('modernBodyNodes');
 const modern=(modernAction&&(modernRoot||modernPost))||
   (modernRoot&&modernPost&&modernBody)||(modernPost&&modernBody&&present('baseUiPortals'));
 return modern&&legacy?'mixed':modern?'modern':legacy?'legacy':'unknown';
}
export function sanitizeLayout(o){
 if(!o||typeof o!=='object')return null;
 const result={pageType:enumOf(o.pageType,['home','post_detail','search','compose','profile','media','other']),language:enumOf(o.language,['zh','en','ja','ko','es','fr','de','it','pt','ru','ar','id','vi','th','tr','hi','pl','nl','uk','other']),
  ...fields(o,['viewportWidth','viewportHeight'],v=>int(v,10000)),
  ...fields(o,['articles','tweetContainers','standardReplyControls','standardEditors','roleDialogs','nativeDialogs','editableCandidates','inlineCandidates','nonstandardCandidates','dialogStandardEditors'],int),
  modernAppMarker:bool(o.modernAppMarker),modernBundlePresent:bool(o.modernBundlePresent),
  ...fields(o,['modernReplyControls','textareaCandidates','modernPostWrappers','modernBodyNodes','modernCanonicalLinks','modernQuoteFrames','baseUiPortals','legacyBodyNodes','dialogTextareaCandidates'],int),
  ...fields(o,['documentFocused','pageVisible','hasReplyRouteParameter'],bool),
  readyState:enumOf(o.readyState,['loading','interactive','complete']),
  ...fields(o,['forms','openShadowHosts','translateMarkers'],int),
  ...fields(o,['nativeTranslationClass','googleFontWrapper','bilingualMarker'],bool),
  dialogs:arr(o.dialogs,3,d=>({node:node(d?.node),
    ...fields(d,['ariaModal','insideBaseUiPortal','focusedInside'],bool),
    ...fields(d,['articles','modernBodyNodes','modernWrappers','modernCanonicalLinks','modernQuoteFrames','legacyBodyNodes','standardEditors','textareaEditors','editors'],int)})),
  focusedEditor:node(o.focusedEditor),focusedInsideDialog:bool(o.focusedInsideDialog),
  candidates:arr(o.candidates,5,e=>({node:node(e?.node),...fields(e,['standard','insideRoleDialog','insideNativeDialog','focused'],bool)}))};
 result.layoutFamily=classifyLayout(result);
 return result;
}
export function sanitizeRender(o){
 if(!o||typeof o!=='object')return null;
 return {source:enumOf(o.source,['none','active','lingering']),...fields(o,['connected','intersectsViewport','displayHidden','visibilityHidden','transparent','collapsed','panelPresent'],bool),
  ...fields(o,['stylesheetCount','stylesheetsLoaded'],v=>int(v,4)),occlusion:enumOf(o.occlusion,['none','partial','all']),...fields(o,['width','height'],v=>int(v,10000))};
}
function matchEvidence(o){
 if(!o||typeof o!=='object')return null;
 return {...fields(o,['nativeTranslationClass','sourceGoogleFontWrapper','previewGoogleFontWrapper','sourceBilingualMarker','previewBilingualMarker','exactMatch','prefixMatch','reversePrefixMatch','mediaSuffixPresent','mediaSuffixValid','capturedPhoto','capturedMedia','capturedQuote','verifiedParent','matched','documentFocused','pageVisible'],bool),
 ...fields(o,['sourceLength','previewLength','sourceInvisible','previewInvisible'],v=>int(v,10000))};
}
function compactEvidence(o){
 if(!o||typeof o!=='object')return null;
 return {...fields(o,['expansion','expansionIdPresent','authorMatches','timestampPresent','conflict','matched','timelinePreviewPresent','timelinePreviewMatched'],bool),...fields(o,['sourceTextVariants','modalTextVariants'],v=>int(v,5))};
}
function associationFact(f){
 if(!f||typeof f!=='object')return null;
 return {atMs:int(f.atMs,60000),value:{...fields(f.value,['routeAllowed','sourceUnchanged'],bool),...fields(f.value,['candidates','dialogs'],int),
 editors:arr(f.value?.editors,5,e=>({editor:node(e?.editor),
 contextDetail:enumOf(e?.contextDetail,['verified_context','verified_route_preview','awaiting_route_preview','route_preview_conflict','duplicate_parent_identity','quote_preview_mismatch','awaiting_parent_article','different_parent_identity','awaiting_verified_parent','awaiting_captioned_quote_parent','unconfirmed_context']),
 ...fields(e,['modal','focused','empty','contextIdentityPresent','contextTextPresent','contextTextMatches'],bool),contextArticleCount:int(e?.contextArticleCount),contextMatches:enumOf(e?.contextMatches,['pending','match','mismatch']),
 matchEvidence:matchEvidence(e?.matchEvidence),compactEvidence:compactEvidence(e?.compactEvidence)}))}};
}
export function sanitizeReproduction(o,stage,reason){
 const state=enumOf(o?.state,['lost','recording','no_click','complete']);
 if(state!=='complete'&&state!=='no_click')return {state};
 return {state,gesture:gesture(o.gesture),click:gesture(o.click),
  samples:arr(o.samples,11,s=>({label:enumOf(s?.label,['armed','before','after_click','300ms','1500ms','4500ms','9500ms','12000ms','20000ms','30000ms','finish']),atMs:int(s?.atMs,60000),layout:sanitizeLayout(s?.layout),render:sanitizeRender(s?.render)})),
  details:arr(o.details,3,detail),
  clickCaptured:bool(o.clickCaptured),clickRelation:o.clickRelation?fields(o.clickRelation,['sameNode','sameArticle','sameControl'],bool):null,
  additionalClicks:int(o.additionalClicks),recordedMs:int(o.recordedMs,60000),
  marksTruncated:bool(o.marksTruncated),factsTruncated:bool(o.factsTruncated),
  marks:arr(o.marks,64,m=>({stage:enumOf(m?.stage,stage),reason:enumOf(m?.reason,reason),atMs:int(m?.atMs,60000)})),
  facts:arr(o.facts,20,associationFact).filter(Boolean),
  associationTransition:{lastMatch:associationFact(o.associationTransition?.lastMatch),firstMismatch:associationFact(o.associationTransition?.firstMismatch)},
  sampleErrors:int(o.sampleErrors,100)};
}
export function environment(userAgent,tab,manifest){
 const host=(()=>{try{const u=new URL(tab?.url);return u.protocol==='https:'?enumOf(u.hostname,['x.com','twitter.com','www.x.com','www.twitter.com']):'unknown';}catch{return 'unknown';}})();
 const matches=manifest?.content_scripts?.flatMap(x=>x.matches||[])||[];
 return {browserFamily:/Edg\//.test(userAgent)?'edge':/OPR\//.test(userAgent)?'opera':/Chrome\//.test(userAgent)?'chrome_compatible':/Chromium\//.test(userAgent)?'chromium':'unknown',
  os:/Android/.test(userAgent)?'android':/Windows/.test(userAgent)?'windows':/Macintosh|Mac OS X/.test(userAgent)?'macos':/CrOS/.test(userAgent)?'chromeos':/Linux/.test(userAgent)?'linux':'unknown',
  incognito:bool(tab?.incognito),pageHost:host,manifestHostMatch:host==='unknown'?null:matches.includes('https://'+host+'/*')};
}
// A hypothesis, not an instruction to loosen matching or generate from unverified posts.
export function classifyFailure(r){
 if(r.page==='other'||r.page==='no_tab')return 'wrong_tab';
 if(r.environment?.manifestHostMatch===false)return 'manifest_host_not_matched';
 if(r.contentScript!=='running')return 'content_script_unreachable';
 if(r.floatingEnabled===false)return 'floating_disabled';
 const p=r.probe,rep=r.reproduction;
 if(rep?.state==='lost')return 'capture_lost';
 if(rep?.state==='no_click')return 'no_click_captured';
 if(rep?.state!=='complete')return 'reproduction_needed';
 const g=rep.click||rep.gesture;
 if(rep.clickCaptured===false&&!rep.marks?.some(m=>m.stage==='activated'))return 'no_click_captured';
 if(!g)return 'click_shape_unavailable';
 if(g.rule==='unrecognized')return 'reply_control_unrecognized';
 if(g.post.article===false)return 'post_container_unrecognized';
 if(g.post.identityVerified===false)return 'post_identity_unverified';
 if(g.post.mainTextPresent===false&&g.post.quoteTextPresent!==true)return 'post_text_missing';
 const marks=rep.marks||[],has=(s,c)=>marks.some(m=>m.stage===s&&m.reason===c);
 if(!has('activated','trusted_reply_click'))return 'activation_not_completed';
 if(has('rejected','reply_context_unconfirmed')){
   const detail=rep.marks.filter(m=>m.stage==='context_detail').at(-1)?.reason;
   return ['google_translation_conflict_suspected','third_party_translation_conflict_suspected','translation_conflict_suspected'].includes(detail)?detail:'reply_context_unconfirmed';
 }
 if(!has('bound','new_focused_reply_editor')&&!has('copy_only','new_editor_unverified_parent')){
   const layouts=rep.samples.map(s=>s.layout).filter(Boolean);
   const first=layouts[0],last=layouts.at(-1);
   if(last&&first&&last.inlineCandidates>first.inlineCandidates&&last.dialogStandardEditors===0)return 'inline_editor_candidate';
   if(last&&first&&last.nonstandardCandidates>first.nonstandardCandidates&&last.dialogStandardEditors===0)return 'nonstandard_editor_candidate';
   if(last&&last.nativeDialogs>0&&last.dialogStandardEditors===0)return 'native_dialog_candidate';
   return 'association_not_bound';
 }
 if(has('window','disabled_by_setting'))return 'floating_disabled';
 if(has('window','prepare_failed'))return 'prepare_failed';
 if(!has('window','mounted'))return 'window_not_mounted';
 const surfaces=rep.samples.map(s=>s.render).filter(x=>x?.source==='active'&&x.connected===true);
 if(surfaces.some(x=>x.displayHidden||x.visibilityHidden||x.transparent||x.intersectsViewport===false||x.occlusion==='all'))return 'window_render_issue';
 if(surfaces.some(x=>x.stylesheetCount>0&&x.stylesheetsLoaded===0))return 'stylesheet_not_loaded_during_capture';
 if(has('generation','failed'))return 'generation_failed';
 if(has('generation','requested')&&!has('generation','succeeded'))return 'generation_pending_at_capture_end';
 if(has('account','account_not_ready'))return 'account_not_ready_during_capture';
 if(has('fill','verified'))return 'fill_verified';
 if(has('fill','draft_protected'))return 'fill_draft_protected';
 if(has('fill','not_safe_to_focus'))return 'fill_safety_blocked';
 if(has('fill','not_accepted'))return 'fill_not_accepted';
 if(has('fill','readback_mismatch')||has('fill','user_modified'))return 'fill_readback_mismatch';
 if(has('fill','recommendation_skip'))return 'generation_recommended_skip';
 return 'window_mounted_during_capture';
}
