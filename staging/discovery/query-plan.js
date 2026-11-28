// User-selected search topics only. Search syntax is a hint, never proof of blue verification.
export function buildSearchPlan(topics,{language=null}={}){
 if(!Array.isArray(topics)||topics.length<1||topics.length>6||language!==null&&!["zh","en","ja","es","fr","de","ko"].includes(language))throw Error("invalid_search_plan");
 const map=new Map();
 for(const topic of topics){if(!Array.isArray(topic)||topic.length<1||topic.length>5)throw Error("invalid_topic");
 const words=[...new Set(topic.map(x=>{if(typeof x!=="string")throw Error("invalid_term");const s=x.normalize("NFKC").trim();if(!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,39}$/u.test(s)||["OR","AND","NOT"].includes(s.toUpperCase()))throw Error("invalid_term");return s;}))];
 const query="("+words.map(x=>'"'+x+'"').join(" OR ")+") filter:verified -filter:replies -filter:retweets"+(language?" lang:"+language:"");
 map.set(query,Object.freeze({query,sort:"latest"}));}
 return Object.freeze([...map.values()]);
}
