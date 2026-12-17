(() => {
  "use strict";
  if (window.top !== window) return;

  // The virtual-row measurement strategy follows the MIT-licensed filtering
  // approach in Control Panel for Twitter:
  // https://github.com/insin/control-panel-for-twitter/blob/fc26ba226b3e86b2d8ba341dc796698f4c02a014/script.js
  const FILTER_MARK = "data-xrh-unreplied-hidden";
  const CONTROL_MARK = "data-xrh-unreplied-control";
  const STYLE_MARK = "data-xrh-unreplied-style";
  const RESERVED = new Set(["i", "home", "explore", "search", "notifications", "messages", "compose", "settings", "privacy"]);
  let timer = null;
  let control = null;
  let activeRoot = null;
  const previousHiddenRows = new WeakMap();
  const attemptedMeasurements = new WeakMap();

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
    for (const link of root.querySelectorAll("a[href]")) {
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
    // Modern X places the post permalink on the row wrapper rather than on
    // the article itself. Walk only this row's ancestors; never inspect quotes.
    for (let node = article; node && !node.matches?.("li[data-index]"); node = node.parentElement) {
      const match = (node.getAttribute?.("data-href") || "").match(/^\/[A-Za-z0-9_]{1,15}\/status\/(\d+)(?:[/?#]|$)/);
      if (match) return match[1];
    }
    return null;
  }

  function tweetState(article, expectedId = null) {
    const key = Object.keys(article).find(k => k.startsWith("__reactFiber$"));
    let fiber = key ? article[key] : null;
    for (let depth = 0; fiber && depth < 80; depth++, fiber = fiber.return) {
      for (const props of [fiber.memoizedProps, fiber.alternate?.memoizedProps]) {
        let tweet = props && (props.tweet || props.data?.tweet);
        if (!tweet) continue;
        if (tweet.tweet && (tweet.tweet.legacy || tweet.tweet.id_str || tweet.tweet.rest_id)) tweet = tweet.tweet;
        const legacy = tweet.legacy || tweet;
        const id = String(tweet.rest_id || tweet.id_str || legacy.id_str || "");
        if (!/^\d+$/.test(id) || (expectedId && id !== expectedId)) continue;
        const core = tweet.core?.user_results?.result || tweet.user_results?.result;
        const author = String(core?.legacy?.screen_name || core?.screen_name ||
          tweet.author?.screen_name || legacy.screen_name || "").toLowerCase();
        const parentId = String(legacy.in_reply_to_status_id_str || legacy.in_reply_to_status_id ||
          tweet.in_reply_to_status_id_str || tweet.in_reply_to_status_id || "");
        return { id, parentId: /^\d+$/.test(parentId) ? parentId : null, author };
      }
      // X renders each tweet inside its own virtual list row. Do not mistake
      // the parent conversation's React props for this reply's post data.
      if (fiber.stateNode?.matches?.("li[data-index]")) break;
    }
    return null;
  }

  function detailRoute() {
    const match = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)(?:\/(?:photo|video)\/\d+)?\/?$/);
    return match && !RESERVED.has(match[1].toLowerCase())
      ? { owner: match[1].toLowerCase(), rootId: match[2] }
      : null;
  }

  function primaryColumn() {
    return document.querySelector('main [data-testid="primaryColumn"]') || document.querySelector("main");
  }

  function topLevelArticles(column) {
    return [...column.querySelectorAll("article")].filter(article => !article.parentElement?.closest("article"));
  }

  function rootPost(column, route, owner) {
    return topLevelArticles(column).find(article => {
      if (permalinkId(article) !== route.rootId) return false;
      const state = tweetState(article, route.rootId);
      return (articleHandle(article) || state?.author) === owner;
    }) || null;
  }

  function sortControl(column) {
    const labels = /\b(relevant|relevance|most\s+relevant|most\s+recent|latest|top|sort(?:ing)?\s+repl(?:y|ies)|repl(?:y|ies)\s+sort)\b|相关性|最相关|最新(?:回复)?|最热门|热门|按时间|按相关性/i;
    return [...column.querySelectorAll('button,[role="button"],[role="menuitem"]')].find(node => {
      if (node.closest("article") || node.hasAttribute(CONTROL_MARK)) return false;
      const testId = node.getAttribute("data-testid") || "";
      const text = [
        node.getAttribute("aria-label"),
        node.getAttribute("title"),
        node.innerText,
        node.textContent,
        testId
      ].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
      return /sort.*repl|reply.*sort/i.test(testId) || labels.test(text);
    }) || null;
  }

  function styleControl(button, pressed) {
    button.setAttribute("aria-pressed", String(pressed));
    button.style.cssText = [
      "appearance:none",
      "display:inline-flex",
      "align-items:center",
      "justify-content:center",
      "gap:6px",
      "margin-left:8px",
      "padding:5px 12px",
      "min-height:34px",
      "border:1px solid " + (pressed ? "#1d9bf0" : "rgba(127,127,127,.38)"),
      "border-radius:9999px",
      "background:" + (pressed ? "#1d9bf0" : "transparent"),
      "color:" + (pressed ? "#fff" : "inherit"),
      "font:inherit",
      "font-size:13px",
      "font-weight:700",
      "line-height:1",
      "white-space:nowrap",
      "cursor:pointer",
      "vertical-align:middle"
    ].join(";");
  }

  function updateControl(count = 0) {
    if (!control) return;
    const pressed = Boolean(activeRoot);
    styleControl(control, pressed);
    const label = control.querySelector("[data-xrh-filter-label]");
    const badge = control.querySelector("[data-xrh-filter-count]");
    if (label) label.textContent = pressed ? "未回复" : "筛选未回复";
    if (badge) {
      badge.textContent = Number.isFinite(count) && count > 0 ? String(count) : "";
      badge.style.cssText = "display:" + (count > 0 ? "inline-flex" : "none") +
        ";align-items:center;justify-content:center;min-width:17px;height:17px;padding:0 4px;border-radius:999px;" +
        "background:" + (pressed ? "rgba(255,255,255,.22)" : "rgba(29,155,240,.14)") +
        ";color:" + (pressed ? "#fff" : "#1d9bf0") + ";font-size:11px;font-weight:700;";
    }
    control.setAttribute("aria-label", pressed
      ? "显示全部评论；当前未回复评论 " + count + " 条"
      : "筛选并只显示未回复的真实评论；当前 " + count + " 条");
  }

  function installControl(sort, rootId) {
    if (!sort) return null;
    if (!control) {
      control = document.createElement("button");
      control.type = "button";
      control.setAttribute(CONTROL_MARK, "");
      control.setAttribute("aria-pressed", "false");
      const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      icon.setAttribute("viewBox", "0 0 24 24");
      icon.setAttribute("width", "15");
      icon.setAttribute("height", "15");
      icon.setAttribute("fill", "none");
      icon.setAttribute("stroke", "currentColor");
      icon.setAttribute("stroke-width", "2");
      icon.setAttribute("stroke-linecap", "round");
      icon.setAttribute("stroke-linejoin", "round");
      icon.setAttribute("aria-hidden", "true");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", "M4 5h16l-6.5 7.2v5.3l-3 1.5v-6.8L4 5z");
      icon.appendChild(path);
      const label = document.createElement("span");
      label.setAttribute("data-xrh-filter-label", "");
      label.textContent = "筛选未回复";
      const badge = document.createElement("span");
      badge.setAttribute("data-xrh-filter-count", "");
      control.append(icon, label, badge);
      control.addEventListener("click", event => {
        if (!event.isTrusted) return;
        const currentRoot = control?.getAttribute("data-xrh-root-id");
        activeRoot = activeRoot ? null : { rootId: currentRoot, path: location.pathname };
        updateControl();
        schedule();
      });
    }
    control.setAttribute("data-xrh-root-id", rootId);
    if (control.parentElement !== sort.parentElement || sort.nextElementSibling !== control) {
      sort.insertAdjacentElement("afterend", control);
    }
    updateControl();
    return control;
  }

  function ensureStyle() {
    if (document.querySelector("[" + STYLE_MARK + "]")) return;
    const style = document.createElement("style");
    style.setAttribute(STYLE_MARK, "");
    style.textContent =
      'main [data-xrh-unreplied-hidden],main [data-testid="primaryColumn"] [data-xrh-unreplied-hidden]{display:none!important}' +
      'button[data-xrh-unreplied-control]:not([aria-pressed="true"]):hover{background:rgba(29,155,240,.1)!important;border-color:#1d9bf0!important}' +
      'button[data-xrh-unreplied-control]:focus-visible{outline:2px solid #1d9bf0;outline-offset:2px}' +
      'main [data-testid="primaryColumn"] li[data-index]:has(>[data-xrh-unreplied-hidden]):not(:has(>:not([data-xrh-unreplied-hidden]))){height:1px!important;min-height:1px!important;overflow:hidden!important}';
    (document.head || document.documentElement).appendChild(style);
  }

  function filterContainer(article) {
    const row = article.closest("li[data-index]");
    if (row) {
      let item = article;
      while (item.parentElement && item.parentElement !== row) item = item.parentElement;
      return { item, row, list: row.parentElement };
    }
    const cell = article.closest('[data-testid="cellInnerDiv"]');
    return { item: cell || article, row: null, list: null };
  }

  function threadRecords(column) {
    const records = [];
    for (const article of topLevelArticles(column)) {
      const id = permalinkId(article);
      if (!id) continue;
      const state = tweetState(article, id);
      if (!state) continue;
      records.push({
        id: state.id,
        parentId: state.parentId,
        author: articleHandle(article) || state.author,
        article,
        target: filterContainer(article)
      });
    }
    return records;
  }

  function virtualizerFor(list) {
    if (!list) return null;
    const key = Object.keys(list).find(name => name.startsWith("__reactFiber$"));
    for (let fiber = key ? list[key] : null, depth = 0; fiber && depth < 50; fiber = fiber.return, depth++) {
      const candidate = fiber.memoizedProps?.virtualizer;
      if (typeof candidate?.resizeItem === "function" &&
          typeof candidate.options?.getItemKey === "function" &&
          typeof candidate.itemSizeCache?.get === "function") return candidate;
    }
    return null;
  }

  function syncVirtualRows(column) {
    const lists = [...column.querySelectorAll("ul")].filter(list =>
      [...list.children].some(row => row.matches("li[data-index]")));
    for (const list of lists) {
      const rows = [...list.children].filter(row => row.matches("li[data-index]"));
      const currentHidden = new Set(rows.filter(row =>
        row.children.length > 0 && [...row.children].every(item => item.hasAttribute(FILTER_MARK))));
      const previous = previousHiddenRows.get(list) || new Set();
      const virtualizer = virtualizerFor(list);
      if (!virtualizer || virtualizer.options.horizontal || !list.isConnected) {
        previousHiddenRows.set(list, new Set([...currentHidden, ...previous].filter(row => row.parentElement === list)));
        continue;
      }
      const updates = [];
      for (const row of rows) {
        if (!currentHidden.has(row) && !previous.has(row)) continue;
        const index = Number(row.getAttribute("data-index"));
        if (!Number.isInteger(index) || index < 0 || index >= virtualizer.options.count) continue;
        const height = row.offsetHeight;
        if (!(height > 0)) continue;
        const key = virtualizer.options.getItemKey(index);
        const cached = virtualizer.itemSizeCache.get(key);
        if (cached === height) {
          attemptedMeasurements.delete(row);
          continue;
        }
        const last = attemptedMeasurements.get(row);
        if (last?.virtualizer === virtualizer && last.index === index &&
            last.key === key && last.height === height && last.cached === cached) continue;
        updates.push({ row, index, key, height, cached });
      }
      for (const entry of updates) {
        if (!list.isConnected) break;
        if (entry.row.parentElement !== list ||
            Number(entry.row.getAttribute("data-index")) !== entry.index ||
            virtualizer.options.getItemKey(entry.index) !== entry.key) continue;
        attemptedMeasurements.set(entry.row, {
          virtualizer, index: entry.index, key: entry.key, height: entry.height, cached: entry.cached
        });
        try { virtualizer.resizeItem(entry.index, entry.height); }
        catch { attemptedMeasurements.delete(entry.row); }
      }
      const nextHidden = new Set(currentHidden);
      for (const row of previous) {
        if (row.parentElement !== list || currentHidden.has(row)) continue;
        const index = Number(row.getAttribute("data-index"));
        if (!Number.isInteger(index) || index < 0 || index >= virtualizer.options.count) continue;
        const key = virtualizer.options.getItemKey(index);
        if (row.offsetHeight > 0 && virtualizer.itemSizeCache.get(key) !== row.offsetHeight) nextHidden.add(row);
      }
      if (nextHidden.size) previousHiddenRows.set(list, nextHidden);
      else previousHiddenRows.delete(list);
    }
  }

  function restoreFiltered(column) {
    if (!column) return;
    for (const item of column.querySelectorAll("[" + FILTER_MARK + "]")) item.removeAttribute(FILTER_MARK);
    syncVirtualRows(column);
  }

  function applyFilter(column, rootId, owner) {
    ensureStyle();
    const records = threadRecords(column);
    const byId = new Map(records.map(item => [item.id, item]));
    const directComments = records.filter(item => item.parentId === rootId && item.author !== owner);
    const answered = new Set();
    for (const item of records) {
      if (item.author !== owner || !item.parentId) continue;
      let parent = byId.get(item.parentId);
      const seen = new Set();
      while (parent && !seen.has(parent.id)) {
        seen.add(parent.id);
        if (parent.parentId === rootId) { answered.add(parent.id); break; }
        parent = parent.parentId ? byId.get(parent.parentId) : null;
      }
    }
    // Keep only first-level comments with no loaded owner reply. Preserve rows
    // whose parent/author metadata is missing rather than hiding uncertain content.
    const visibleIds = new Set(directComments.filter(item => !answered.has(item.id)).map(item => item.id));
    const threadRootComment = item => {
      let current = item;
      const seen = new Set();
      while (current && !seen.has(current.id)) {
        seen.add(current.id);
        if (current.parentId === rootId) return current.id;
        current = current.parentId ? byId.get(current.parentId) : null;
      }
      return null;
    };
    const desired = new Set();
    for (const item of records) {
      if (item.id === rootId) continue;
      const firstLevelId = threadRootComment(item);
      if (!firstLevelId || (item.id === firstLevelId && visibleIds.has(firstLevelId))) continue;
      const target = item.target;
      desired.add(target.item);
    }
    for (const item of column.querySelectorAll("[" + FILTER_MARK + "]")) {
      if (!desired.has(item)) item.removeAttribute(FILTER_MARK);
    }
    for (const item of desired) item.setAttribute(FILTER_MARK, "");
    syncVirtualRows(column);
    updateControl(visibleIds.size);
  }

  function clearControl() {
    if (control?.isConnected) control.remove();
    control = null;
  }

  function scan() {
    timer = null;
    const route = detailRoute();
    const column = primaryColumn();
    const owner = viewerHandle();
    if (activeRoot && (!route || activeRoot.path !== location.pathname || route.rootId !== activeRoot.rootId)) {
      activeRoot = null;
    }
    if (!column || !route || !owner || owner !== route.owner || RESERVED.has(route.owner)) {
      if (column) restoreFiltered(column);
      clearControl();
      return;
    }
    const root = rootPost(column, route, owner);
    const sort = sortControl(column);
    if (!root) {
      if (activeRoot) restoreFiltered(column);
      clearControl();
      return;
    }
    // Prefer X's reply-sort row. If X changes its label/markup, keep the
    // control visible directly after the verified own post instead of hiding it.
    installControl(sort || root, route.rootId);
    if (activeRoot) applyFilter(column, route.rootId, owner);
    else restoreFiltered(column);
  }

  function schedule() {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(scan, 120);
  }

  const observer = new MutationObserver(records => {
    if (records.every(record =>
      record.target.closest?.("[" + CONTROL_MARK + "],[" + STYLE_MARK + "]") ||
      [...record.addedNodes, ...record.removedNodes].every(node =>
        node.nodeType !== 1 || node.matches?.("[" + CONTROL_MARK + "],[" + STYLE_MARK + "]") ||
        node.closest?.("[" + CONTROL_MARK + "],[" + STYLE_MARK + "]")
      )
    )) return;
    schedule();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  window.addEventListener("popstate", schedule);
  window.addEventListener("pagehide", () => {
    observer.disconnect();
    if (timer !== null) clearTimeout(timer);
    restoreFiltered(primaryColumn());
  }, { once: true });
  schedule();
})();