/*
 * Adapted from X View Counts Back by Samuel Zhang.
 * Copyright (c) 2026 Samuel Zhang. MIT License:
 * third_party/x-view-counts-back/LICENSE
 * This page-world script reads view counts already delivered by X to this tab
 * and restores X's native-style timeline count. It makes no network requests.
 */
// X View Counts Back. Runs in the page's own world (injected by loader.js).
// X still sends each post's view count in its API responses; it stopped drawing it in feeds.
(function () {
  "use strict";
  if (window.__xrhViewsBack) return;
  window.__xrhViewsBack = true;

  const MARK = "data-xrh-views-back";
  const COUNT = "data-xrh-views-back-count";
  const PLAIN = "data-xrh-views-back-plain";
  const MAX_CACHED = 5000;
  const views = new Map(); // post id -> view count

  const remember = (id, count, onlyIfMissing) => {
    if (id === null || id === undefined) return;
    if (!(typeof count === "number" || (typeof count === "string" && /^\d+$/.test(count)))) return;
    const n = Number(count);
    if (!Number.isInteger(n) || n < 0) return;
    const key = String(id);
    if (onlyIfMissing && views.has(key)) return;
    views.delete(key);
    views.set(key, n);
    if (views.size > MAX_CACHED) views.delete(views.keys().next().value);
  };

  const harvest = (node, depth, onlyIfMissing) => {
    if (!node || typeof node !== "object" || depth > 60) return;
    if (Array.isArray(node)) { for (const x of node) harvest(x, depth + 1, onlyIfMissing); return; }
    const id = node.rest_id || node.id_str;
    const v = node.views || node.ext_views;
    if (id && v) remember(id, v.count, onlyIfMissing);
    if (id) remember(id, node.view_count, onlyIfMissing);
    for (const k in node) { const x = node[k]; if (x && typeof x === "object") harvest(x, depth + 1, onlyIfMissing); }
  };

  // Only X's own API: api.x.com, or /i/api/ on x.com or twitter.com.
  const isApi = (raw) => {
    try {
      const u = new URL(raw, location.href);
      return /^api\.(x|twitter)\.com$/.test(u.hostname) ||
        (/^(x|twitter)\.com$/.test(u.hostname) && u.pathname.startsWith("/i/api/"));
    } catch (_) { return false; }
  };
  const takeText = (text) => {
    if (!text || text.length < 2) return;
    try { harvest(JSON.parse(text), 0); schedule(); } catch (_) {}
  };

  const origFetch = window.fetch;
  window.fetch = function (input) {
    const p = origFetch.apply(this, arguments);
    try {
      const url = String((input && (input.url || input.href)) || input || "");
      if (isApi(url)) {
        p.then((r) => {
          if (/json/.test(r.headers.get("content-type") || "")) r.clone().text().then(takeText).catch(() => {});
        }).catch(() => {});
      }
    } catch (_) {}
    return p;
  };

  const urlOf = new WeakMap();
  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    const first = !urlOf.has(this);
    urlOf.set(this, String(url || ""));
    if (first) {
      this.addEventListener("load", () => {
        try {
          if (!isApi(urlOf.get(this))) return;
          if (this.responseType === "" || this.responseType === "text") takeText(this.responseText);
          else if (this.responseType === "json") { harvest(this.response, 0); schedule(); }
        } catch (_) {}
      });
    }
    return origOpen.apply(this, arguments);
  };

  const harvestInitial = () => {
    // Startup data is older than live responses: only fill gaps.
    try { harvest(window.__INITIAL_DATA__, 0, true); harvest(window.__INITIAL_STATE__, 0, true); schedule(); } catch (_) {}
  };

  // Chromium builds keep the post on the DOM's React data; WebKit builds don't.
  const fromReact = (article) => {
    const key = Object.keys(article).find((k) => k.startsWith("__reactFiber"));
    let f = key && article[key];
    for (let n = 0; f && n < 80; n++, f = f.return) {
      let t = f.memoizedProps && f.memoizedProps.tweet;
      if (t && t.id_str) { t = t.retweeted_status || t; return { id: String(t.id_str), count: t.views && t.views.count }; }
    }
    return null;
  };

  // The post's own id: its timestamp links to its permalink (the original, for a repost).
  const permalinkId = (article) => {
    // Chromium's build wraps it in <time>; the WebKit build doesn't, so fall back to the first bare permalink.
    const timed = article.querySelector("a time")?.closest("a");
    const links = timed ? [timed] : [...article.querySelectorAll('a[href*="/status/"]')];
    for (const a of links) {
      const m = (a.getAttribute("href") || "").match(/\/status\/(\d+)\/?(?:[?#].*)?$/);
      if (m) return m[1];
    }
    // A media post may only link its own photo or video.
    for (const a of links) {
      const m = (a.getAttribute("href") || "").match(/\/status\/(\d+)\/(?:photo|video)\/\d+/);
      if (m) return m[1];
    }
    return null;
  };

  const fmt = (n) => {
    const s = (x, u) => (x < 10 ? x.toFixed(1).replace(/\.0$/, "") : Math.floor(x)) + u;
    if (n >= 1e9) return s(n / 1e9, "B");
    if (n >= 1e6) return s(n / 1e6, "M");
    if (n >= 1e3) return s(n / 1e3, "K");
    return String(n);
  };

  const SVG = "http://www.w3.org/2000/svg";
  const ICON = "M8.75 21V3h2v18h-2zM18 21V8.5h2V21h-2zM4 21l.004-10h2L6 21H4zm9.248 0v-7h2v7h-2z";
  const BLUE = "rgb(29, 155, 240)";
  const REPLY = '[data-testid="reply"], [aria-label$=". Reply"], [aria-label="Reply"]';
  const COUNTED = REPLY + ', [data-testid="retweet"], [data-testid="unretweet"], [aria-label$=". Repost"], [aria-label$=". Reposted"], ' +
    '[data-testid="like"], [data-testid="unlike"], [aria-label$=". Like"], [aria-label$=". Liked"]';
  const slotOf = (bar, el) => (el ? [...bar.children].find((c) => c.contains(el)) : null);
  const strip = (root) => {
    for (const e of [root, ...root.querySelectorAll("*")]) {
      e.removeAttribute("data-testid");
      e.removeAttribute("aria-label");
      e.removeAttribute("aria-pressed");
      e.removeAttribute("role");
      e.removeAttribute("data-engagement-action");
    }
  };

  // Copy X's own Reply button so the count gets X's font, color, size and spacing in any theme.
  // X's Reply button, if it has the layout we copy: button > text box > [icon box with svg, count box].
  const template = (bar) => {
    const reply = bar.querySelector(REPLY);
    const slot = slotOf(bar, reply);
    const btn = reply && (reply.matches("button, [role=button]") ? reply : reply.querySelector("button, [role=button]"));
    const textSrc = btn && btn.firstElementChild;
    if (!slot || !textSrc || textSrc.tagName.toLowerCase() === "svg" || !textSrc.querySelector("svg")) return null;
    return { slot, btn, textSrc };
  };

  const badge = (bar, id, n) => {
    const t = template(bar);
    if (!t) return plainBadge(id, n);
    const { slot, btn, textSrc } = t;

    // A count span to copy: Reply's, or Repost's or Like's when Reply has none.
    let leaf = null;
    for (const c of bar.querySelectorAll(COUNTED)) {
      const live = c.querySelector('[data-testid="app-text-transition-container"]') || c;
      leaf = [...live.querySelectorAll("span")].find((x) => !x.children.length && x.textContent.trim());
      if (leaf) break;
    }

    // A bare button as the slot would nest our link in a button: use a plain flex box instead.
    const wrap = slot === btn ? document.createElement("div") : slot.cloneNode(false);
    if (slot === btn) wrap.style.cssText = "display:flex;flex:1 1 0%;align-items:center;";
    const a = document.createElement("a");
    a.className = btn.className;
    for (const k of btn.childNodes) a.appendChild(k.cloneNode(true));
    wrap.appendChild(a);
    const text = a.firstElementChild;
    // Drop Reply's own count; keep only the icon box, then add ours.
    for (const c of [...text.children]) if (!c.querySelector("svg") && c.tagName.toLowerCase() !== "svg") c.remove();
    strip(wrap);
    const svg = a.querySelector("svg");
    if (svg) {
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      const g = document.createElementNS(SVG, "g");
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("d", ICON);
      g.appendChild(path);
      svg.appendChild(g);
    }
    // One static copy of a count's styled spans (X's live copy may hold two values mid-animation).
    let count;
    if (leaf) {
      const styled = leaf.parentElement && leaf.parentElement.tagName === "SPAN" ? leaf.parentElement.cloneNode(false) : null;
      count = leaf.cloneNode(false);
      const box = document.createElement("div");
      const srcBox = leaf.closest("div");
      if (srcBox && !srcBox.querySelector("svg")) box.className = srcBox.className;
      if (styled) {
        // X wraps each count in a 20px-tall span on its own compositing layer; without it ours sits 1px high and renders thinner.
        const line = document.createElement("span");
        line.style.transform = "translate3d(0,0,0)";
        styled.appendChild(count);
        line.appendChild(styled);
        box.appendChild(line);
      } else box.appendChild(count);
      strip(box);
      text.appendChild(box);
    } else {
      count = document.createElement("span");
      count.style.cssText = "padding-inline:4px 12px;font-size:13px;line-height:16px;";
      text.appendChild(count);
    }
    count.setAttribute(COUNT, "");

    // X's hover: blue icon and text with a faint blue circle behind the icon. Resting color stays X's own.
    if (!text.style.color) text.style.color = getComputedStyle(textSrc).color;
    const resting = text.style.color;
    const halo = svg && svg.previousElementSibling;
    a.addEventListener("mouseenter", () => { text.style.color = BLUE; if (halo) halo.style.backgroundColor = "rgba(29, 155, 240, 0.1)"; });
    a.addEventListener("mouseleave", () => { text.style.color = resting; if (halo) halo.style.backgroundColor = ""; });
    return finish(wrap, a, id, n);
  };

  // Fallback when X's buttons can't be copied.
  const plainBadge = (id, n) => {
    const wrap = document.createElement("div");
    wrap.style.cssText = "display:flex;flex:1 1 0%;align-items:center;";
    wrap.setAttribute(PLAIN, "");
    const a = document.createElement("a");
    a.style.cssText = "display:inline-flex;align-items:center;color:rgb(113,118,123);font-size:13px;line-height:16px;" +
      "text-decoration:none;font-family:TwitterChirp,-apple-system,system-ui,sans-serif;";
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "18.75");
    svg.setAttribute("height", "18.75");
    svg.setAttribute("fill", "currentColor");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", ICON);
    svg.appendChild(path);
    const count = document.createElement("span");
    count.style.cssText = "padding-inline:4px 12px;";
    count.setAttribute(COUNT, "");
    a.appendChild(svg);
    a.appendChild(count);
    wrap.appendChild(a);
    return finish(wrap, a, id, n);
  };

  const finish = (wrap, a, id, n) => {
    wrap.setAttribute(MARK, id);
    a.href = "/i/status/" + id + "/analytics";
    a.style.textDecoration = "none";
    a.addEventListener("click", (e) => e.stopPropagation());
    setCount(wrap, n);
    return wrap;
  };
  const setCount = (wrap, n) => {
    wrap.setAttribute("data-views-count", String(n));
    const a = wrap.querySelector("a");
    a.title = n.toLocaleString() + " views";
    a.setAttribute("aria-label", n.toLocaleString() + " views. View post analytics");
    wrap.querySelector("[" + COUNT + "]").textContent = fmt(n);
  };

  const draw = () => {
    for (const article of document.querySelectorAll("article")) {
      // The post's action bar: the row holding its last Reply button (a quoted post has none).
      // X's newer layout drops role="group" when a post has no engagement and no views.
      const reply = [...article.querySelectorAll(REPLY)].pop();
      const bar = reply && (reply.closest("[data-engagement-action]")?.parentElement || reply.closest('[role="group"]'));
      if (!bar) continue;
      const existing = bar.querySelector("[" + MARK + "]");
      const react = fromReact(article);
      const id = permalinkId(article) || (react && react.id);
      if (!id) { if (existing) existing.remove(); continue; }
      // X still shows this post's views itself (e.g. on its own page): stay out of the way.
      // The newer layout draws it as a bar-chart button in the action bar.
      const native = [...article.querySelectorAll('a[href*="/status/' + id + '/analytics"]'), ...bar.querySelectorAll('use[href="#icon-bar-chart"]')]
        .some((x) => !x.closest("[" + MARK + "]"));
      if (native) { if (existing) existing.remove(); continue; }

      // Live API counts first; the React count only when the API gave none.
      let n = views.get(id);
      if (n === undefined && react && react.id === id) {
        const c = Number(react.count);
        if (react.count !== undefined && react.count !== null && Number.isInteger(c) && c >= 0) n = c;
      }
      if (n === undefined) {
        // Evicted from the cache but still the same post: keep what's drawn.
        if (existing && existing.getAttribute(MARK) !== id) existing.remove();
        continue;
      }

      // Where X used to put it: before the Grok button, or before Bookmark.
      const anchor = bar.querySelector('[aria-label="Grok actions"], [aria-label="Explain this post"]') ||
        bar.querySelector('[data-testid="bookmark"], [data-testid="removeBookmark"], [aria-label^="Bookmark"], [data-engagement-action="bookmark"]');
      const slot = slotOf(bar, anchor);

      let el = existing;
      // Built before X's Reply button was ready: rebuild it as a copy of X's style.
      if (el && el.hasAttribute(PLAIN) && template(bar)) { el.remove(); el = null; }
      if (el && el.getAttribute(MARK) === id) {
        if (el.getAttribute("data-views-count") !== String(n)) setCount(el, n);
      } else {
        if (el) el.remove();
        el = badge(bar, id, n);
      }
      // X may add the Grok, Bookmark and Share buttons after our count: keep it in place.
      if (slot) { if (el.nextElementSibling !== slot || el.parentElement !== bar) bar.insertBefore(el, slot); }
      else if (el.parentElement !== bar) bar.appendChild(el);
    }
  };

  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; try { draw(); } catch (_) {} }, 100);
  }

  harvestInitial();
  document.addEventListener("DOMContentLoaded", harvestInitial, { once: true });
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  schedule();
})();
