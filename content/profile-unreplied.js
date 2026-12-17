(() => {
  "use strict";
  if (window.top !== window) return;

  const ACTION_MARK = "data-xrh-unreplied-action";
  const PANEL_MARK = "data-xrh-unreplied-panel";
  const ROW_MARK = "data-xrh-unreplied-row";
  let timer = null;
  let panel = null;

  let activeTask = null;

  function handleFromUrl(raw) {
    try {
      const url = new URL(raw, location.href);
      const match = url.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/);
      return url.origin === location.origin && match ? match[1].toLowerCase() : null;
    } catch { return null; }
  }

  function viewerHandle() {
    const candidates = [...document.querySelectorAll('a[data-testid="AppTabBar_Profile_Link"][href], nav a[aria-label][href]')];
    const labels = new Set(["profile", "个人资料", "個人資料", "プロフィール"]);
    const handles = new Set();
    for (const link of candidates) {
      const label = (link.getAttribute("aria-label") || "").normalize("NFKC").trim().toLowerCase();
      if (link.matches('nav a[aria-label][href]') && !labels.has(label)) continue;
      const handle = handleFromUrl(link.href);
      if (handle) handles.add(handle);
    }
    return handles.size === 1 ? [...handles][0] : null;
  }

  function articleHandle(article) {
    const root = article.querySelector('[data-testid="User-Name"]') || article;
    for (const link of root.querySelectorAll('a[href]')) {
      const handle = handleFromUrl(link.href);
      if (handle) return handle;
    }
    return null;
  }

  function permalinkId(article) {
    const links = [...article.querySelectorAll('a[href*="/status/"]')];
    const timed = links.find(a => a.querySelector("time"));
    for (const link of timed ? [timed, ...links] : links) {
      const match = (link.getAttribute("href") || "").match(/\/status\/(\d+)(?:\/(?:photo|video)\/\d+)?(?:[?#].*)?$/);
      if (match) return match[1];
    }
    return null;
  }

  function postUrl(article) {
    for (const link of article.querySelectorAll('a[href*="/status/"]')) {
      try {
        const url = new URL(link.href, location.href);
        if (url.origin === location.origin && /^\/[A-Za-z0-9_]{1,15}\/status\/\d+\/?$/.test(url.pathname)) return url.origin + url.pathname;
      } catch {}
    }
    return null;
  }

  function tweetState(article) {
    const key = Object.keys(article).find(k => k.startsWith("__reactFiber$"));
    let fiber = key ? article[key] : null;
    for (let depth = 0; fiber && depth < 80; depth++, fiber = fiber.return) {
      const props = fiber.memoizedProps;
      let tweet = props && (props.tweet || props.data?.tweet);
      if (!tweet) continue;
      if (tweet.tweet && (tweet.tweet.legacy || tweet.tweet.id_str || tweet.tweet.rest_id)) tweet = tweet.tweet;
      const legacy = tweet.legacy || tweet;
      const id = String(tweet.rest_id || tweet.id_str || legacy.id_str || "");
      if (!/^\d+$/.test(id)) continue;
      const core = tweet.core?.user_results?.result || tweet.user_results?.result;
      const author = String(core?.legacy?.screen_name || tweet.author?.screen_name || legacy.screen_name || "").toLowerCase();
      const parentId = String(legacy.in_reply_to_status_id_str || legacy.in_reply_to_status_id || "");
      return { id, parentId: /^\d+$/.test(parentId) ? parentId : null, author };
    }
    return null;
  }

  function textOf(article) {
    const node = article.querySelector('[data-testid="tweetText"]') ||
      [...article.querySelectorAll('div[lang]')].find(n => n.closest("article") === article);
    return (node?.innerText || node?.textContent || "").trim().slice(0, 800);
  }

  function detailRoute() {
    const match = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)(?:\/(?:photo|video)\/\d+)?\/?$/);
    return match ? { owner: match[1].toLowerCase(), rootId: match[2] } : null;
  }

  function detailArticles(column) {
    return [...column.querySelectorAll("article")].filter(a => !a.parentElement?.closest("article"));
  }

  function ensureAction(article, id, owner) {
    if (article.querySelector("[" + ACTION_MARK + "]")) return;
    const group = article.querySelector('[role="group"]');
    if (!group) return;
    const wrap = document.createElement("div");
    wrap.setAttribute(ACTION_MARK, "");
    wrap.style.cssText = "display:flex;justify-content:flex-start;padding:2px 0 8px 52px;";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "筛选未回复";
    button.setAttribute("aria-label", "筛选这条帖子下你尚未回复的评论");
    button.style.cssText = "appearance:none;border:1px solid rgba(127,127,127,.35);border-radius:999px;background:transparent;color:inherit;font:inherit;font-size:13px;padding:6px 12px;cursor:pointer;";
    button.addEventListener("click", event => {
      if (!event.isTrusted) return;
      if (activeTask?.rootId === id && activeTask?.path === location.pathname) {
        activeTask = null;
        if (panel?.isConnected) panel.remove();
        panel = null;
      } else {
        activeTask = { rootId: id, owner, path: location.pathname };
        schedule();
      }
    });
    wrap.appendChild(button);
    group.insertAdjacentElement("afterend", wrap);
  }

  function scanDetail() {
    const route = detailRoute();
    if (!route) return false;
    const owner = viewerHandle();
    if (!owner || owner !== route.owner) return true;
    const column = document.querySelector('main [data-testid="primaryColumn"]') || document.querySelector("main");
    if (!column) return true;
    for (const article of detailArticles(column)) {
      if (article.querySelector("[" + ACTION_MARK + "]")) continue;
      const id = permalinkId(article);
      const state = tweetState(article);
      const author = articleHandle(article) || state?.author;
      if (id !== route.rootId || !state || state.id !== id || state.parentId || author !== owner) continue;
      ensureAction(article, id, owner);
      break;
    }
    return true;
  }

  function threadRecords(column) {
    const records = [];
    let missing = 0;
    for (const article of [...column.querySelectorAll("article")].filter(a => !a.parentElement?.closest("article"))) {
      const state = tweetState(article);
      if (!state) { missing++; continue; }
      const id = permalinkId(article) || state.id;
      if (id !== state.id) { missing++; continue; }
      const url = postUrl(article);
      if (!url) { missing++; continue; }
      records.push({ id: state.id, parentId: state.parentId, author: articleHandle(article) || state.author, text: textOf(article), url });
    }
    return { records, missing };
  }

  function makePanel(root) {
    if (!panel) {
      panel = document.createElement("section");
      panel.setAttribute(PANEL_MARK, "");
      panel.setAttribute("aria-label", "未回复评论筛选结果");
      panel.style.cssText = "margin:10px 0;padding:12px 14px;border:1px solid rgba(127,127,127,.25);border-radius:14px;color:inherit;font:inherit;";
    }
    if (panel.parentElement !== root.parentElement || panel.previousElementSibling !== root) {
      root.insertAdjacentElement("afterend", panel);
    }
    return panel;
  }

  function renderInlineFilter() {
    const task = activeTask;
    const route = detailRoute();
    if (!task || !route || task.path !== location.pathname || task.rootId !== route.rootId || task.owner !== route.owner) return false;
    const column = document.querySelector('main [data-testid="primaryColumn"]') || document.querySelector("main");
    if (!column) return true;
    const root = detailArticles(column).find(article => {
      const state = tweetState(article);
      return permalinkId(article) === task.rootId && state?.id === task.rootId && !state.parentId &&
        (articleHandle(article) || state.author) === task.owner;
    });
    if (!root) return true;
    const target = makePanel(root);
    const { records, missing } = threadRecords(column);
    const byId = new Map(records.map(item => [item.id, item]));
    const rootComments = records.filter(item => item.parentId === task.rootId && item.author && item.author !== task.owner);
    const answered = new Set();
    for (const item of records) {
      if (item.author !== task.owner || !item.parentId) continue;
      let parent = byId.get(item.parentId);
      const seen = new Set();
      while (parent && !seen.has(parent.id)) {
        seen.add(parent.id);
        if (parent.parentId === task.rootId) { answered.add(parent.id); break; }
        parent = parent.parentId ? byId.get(parent.parentId) : null;
      }
    }
    const pending = rootComments.filter(item => !answered.has(item.id));
    target.replaceChildren();
    const heading = document.createElement("div");
    heading.style.cssText = "font-weight:700;font-size:14px;margin-bottom:5px;";
    heading.textContent = "未回复评论 · 当前已加载 " + rootComments.length + " 条，未回复 " + pending.length + " 条";
    const note = document.createElement("div");
    note.style.cssText = "font-size:12px;opacity:.72;line-height:1.5;margin-bottom:8px;";
    note.textContent = "仅根据 X 当前已加载的讨论判断；向下滚动此帖回复继续加载后，列表会自动更新。你的回复出现在当前已加载结果后，该评论会从列表移除。";
    const list = document.createElement("div");
    list.style.cssText = "display:flex;flex-direction:column;gap:8px;";
    for (const item of pending) {
      const row = document.createElement("a");
      row.setAttribute(ROW_MARK, "");
      row.href = item.url;
      row.style.cssText = "display:block;padding:8px 10px;border-radius:10px;background:rgba(127,127,127,.08);color:inherit;text-decoration:none;";
      const author = document.createElement("strong");
      author.textContent = "@" + item.author;
      const body = document.createElement("span");
      body.textContent = item.text ? " · " + item.text : " · 打开查看评论";
      body.style.cssText = "display:inline;margin-left:4px;";
      row.append(author, body);
      list.appendChild(row);
    }
    if (!pending.length) {
      const empty = document.createElement("div");
      empty.textContent = rootComments.length ? "当前已加载的评论都已有你的回复。" : "X 还没有加载到这条帖子的直接评论。";
      empty.style.cssText = "font-size:13px;opacity:.8;";
      list.appendChild(empty);
    }
    target.append(heading, note, list);
    if (missing) target.setAttribute("data-context-incomplete", String(missing));
    else target.removeAttribute("data-context-incomplete");
    return true;
  }

  function scan() {
    timer = null;
    if (activeTask && activeTask.path !== location.pathname) activeTask = null;
    const isDetail = scanDetail();
    const isFiltering = renderInlineFilter();
    if (!isDetail || !isFiltering) {
      if (panel?.isConnected && !activeTask) panel.remove();
      if (!activeTask) panel = null;
    }
  }

  function schedule() {
    if (timer !== null) return;
    timer = setTimeout(scan, 180);
  }

  const observer = new MutationObserver(records => {
    if (records.every(record =>
      record.target.closest?.("[" + PANEL_MARK + "],[" + ACTION_MARK + "]") ||
      [...record.addedNodes, ...record.removedNodes].every(node =>
        node.nodeType !== 1 || node.matches?.("[" + PANEL_MARK + "],[" + ACTION_MARK + "]") || node.closest?.("[" + PANEL_MARK + "],[" + ACTION_MARK + "]")
      )
    )) return;
    schedule();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener("popstate", schedule);
  window.addEventListener("pagehide", () => {
    observer.disconnect();
    if (timer !== null) clearTimeout(timer);
  }, { once: true });
  schedule();
})();