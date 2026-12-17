/* Hyperpass SDK — Sign in with Hypersnap as a script tag.
   Usage:
     <script src="https://auth.castrater.xyz/hyperpass.js"></script>
     const id = await Hyperpass.connect({ app: "my-game" });
     await Hyperpass.request({ type: "cast.publish", text: "hello" });
     const proof = await Hyperpass.request({ type: "score.sign", game: "my-game", score: 123 });
   Self-host: Hyperpass.configure({ origin: "https://pass.example.com" });
   The app never sees keys. The popup is the trust boundary. */
(function () {
  "use strict";
  let origin = "https://auth.castrater.xyz";
  let seq = 0;
  const pending = new Map();
  window.addEventListener("message", e => {
    if (e.origin !== origin) return;
    const d = e.data || {};
    if (d.type !== "hyperpass-result" || !pending.has(d.id)) return;
    const { resolve, reject } = pending.get(d.id);
    pending.delete(d.id);
    if (d.error) reject(new Error(d.error)); else resolve(d.result);
  });
  function hostTheme() {
    const cs = getComputedStyle(document.documentElement);
    const v = n => cs.getPropertyValue(n).trim() || undefined;
    return { bg: v("--hyperpass-bg"), fg: v("--hyperpass-fg"),
      onBg: v("--hyperpass-on-bg"),
      surface: v("--hyperpass-surface"), border: v("--hyperpass-border"),
      radius: v("--hyperpass-radius"), font: v("--hyperpass-font") };
  }
  function emitChange() {
    window.dispatchEvent(new CustomEvent("hyperpass-change",
      { detail: { session: window.Hyperpass.session() } }));
  }
  function payloadFor(req, id) {
    req = { ...req, theme: req.theme || hostTheme() };
    return btoa(JSON.stringify({ ...req, id }))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function popupRequest(req) {
    return new Promise((resolve, reject) => {
      const id = "hp" + (++seq) + Math.random().toString(36).slice(2, 8);
      pending.set(id, { resolve, reject });
      const popup = window.open(origin + "/auth.html#sdk=" + payloadFor(req, id),
        "hyperpass", "width=480,height=760");
      if (!popup) { pending.delete(id); reject(new Error("popup blocked")); return; }
      const watch = setInterval(() => {
        if (popup.closed && pending.has(id)) {
          clearInterval(watch); pending.delete(id);
          reject(new Error("cancelled"));
        }
      }, 500);
    });
  }
  function iframeRequest(req) {
    return new Promise((resolve, reject) => {
      const id = "hp" + (++seq) + Math.random().toString(36).slice(2, 8);
      const frame = document.createElement("iframe");
      frame.style.display = "none";
      // Consent/unlock replies come back immediately; this timeout only
      // guards a hung frame. It must outlast a slow submit, or the popup
      // fallback would repeat an action that already landed.
      const timer = setTimeout(() => { cleanup(); reject(new Error("consent-required")); }, 45000);
      function cleanup() { clearTimeout(timer); pending.delete(id); frame.remove(); }
      pending.set(id, {
        resolve: v => { cleanup(); resolve(v); },
        reject: e => { cleanup(); reject(e); },
      });
      frame.src = origin + "/auth.html#sdk=" + payloadFor(req, id);
      document.body.appendChild(frame);
    });
  }
  async function request(req) {
    try { return await iframeRequest(req); }
    catch (e) {
      if (e.message === "consent-required") return popupRequest(req);
      throw e;
    }
  }
  const SESSION_KEY = "hyperpass-session";
  let libsPromise = null;
  function loadLibs() {
    if (!libsPromise) libsPromise = (async () => {
      for (const src of ["/auth-crypto.js", "/hypersnap.js"]) {
        await new Promise((resolve, reject) => {
          const el = document.createElement("script");
          el.src = origin + src; el.onload = resolve; el.onerror = reject;
          document.head.appendChild(el);
        });
      }
      return { A: window.HSAuth, H: window.HSHypersnap };
    })();
    return libsPromise;
  }
  async function directRequest(req) {
    const cached = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    const signer = cached && cached.identity && cached.identity.appSigner;
    if (!signer || signer.exp < Date.now() || !signer.scopes.includes(req.type))
      return null;
    const { A, H } = await loadLibs();
    const seed = A.unhex(signer.seed), pub = A.unhex(signer.pub);
    const fid = BigInt(cached.identity.fid);
    let built = null;
    if (req.type === "cast.publish") built = await H.buildCast({ signerSeed: seed,
      signerPub: pub, fid, text: String(req.text || "").slice(0, 320),
      ...(req.parentFid ? { parentFid: BigInt(req.parentFid), parentHash: req.parentHash } : {}),
      ...(req.parentUrl ? { parentUrl: req.parentUrl } : {}),
      ...(req.embedUrl ? { embedUrl: req.embedUrl } : {}),
      ...(req.quoteFid ? { quoteFid: BigInt(req.quoteFid), quoteHash: req.quoteHash } : {}) });
    else if (req.type === "reaction.like" || req.type === "cast.recast" || req.type === "reaction.remove")
      built = await H.buildReaction({ signerSeed: seed, signerPub: pub, fid,
        reactionType: req.type === "cast.recast" ? 2 : 1,
        targetFid: BigInt(req.targetFid), targetHash: req.targetHash,
        remove: req.type === "reaction.remove" });
    else if (req.type === "link.follow" || req.type === "link.unfollow")
      built = await H.buildLink({ signerSeed: seed, signerPub: pub, fid,
        targetFid: BigInt(req.targetFid), remove: req.type === "link.unfollow" });
    else if (req.type === "cast.remove")
      built = await H.buildCastRemove({ signerSeed: seed, signerPub: pub, fid,
        targetHash: req.targetHash });
    else if (req.type === "profile.update") {
      const fields = [[1, req.pfp], [2, req.displayName], [3, req.bio],
        [5, req.url], [7, req.location], [10, req.banner]]
        .filter(f => typeof f[1] === "string" && f[1].length);
      let last = null;
      for (const [type, value] of fields) {
        const m = await H.buildUserData({ signerSeed: seed, signerPub: pub, fid,
          userDataType: type, value: String(value).slice(0, 256) });
        last = await submitDirect(A, m);
        await new Promise(r => setTimeout(r, 1100));
      }
      return { fid: cached.identity.fid, hash: last && last.hash };
    }
    if (!built) return null;
    const r = await submitDirect(A, built);
    return { hash: r.hash || A.hex(built.hash), fid: cached.identity.fid,
      text: req.text || undefined };
  }
  async function submitDirect(A, built) {
    const r = await fetch(origin + "/api/submit", { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: A.hex(built.message) }) });
    if (!r.ok) throw new Error("submit failed " + r.status);
    return r.json();
  }

  window.Hyperpass = {
    configure(opts) { if (opts && opts.origin) origin = opts.origin.replace(/\/$/, ""); },
    session() {
      try {
        const s = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
        return s && s.origin === origin ? s.identity : null;
      } catch (e) { return null; }
    },
    async casts(opts) {
      const q = new URLSearchParams();
      if (opts && opts.parentUrl) q.set("parentUrl", opts.parentUrl);
      if (opts && opts.parentFid) { q.set("parentFid", opts.parentFid); q.set("parentHash", opts.parentHash); }
      const r = await fetch(origin + "/api/casts?" + q.toString());
      if (!r.ok) throw new Error("casts read failed");
      return (await r.json()).casts || [];
    },
    button(opts) {
      const mount = () => {
        if (document.getElementById("hyperpass-btn")) return;
        const b = document.createElement("button");
        b.id = "hyperpass-btn";
        b.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:99999;" +
          "padding:12px 18px;border:1px solid var(--hyperpass-border,transparent);cursor:pointer;" +
          "background:var(--hyperpass-bg,#111827);color:var(--hyperpass-on-bg,#fff);font:600 15px var(--hyperpass-font,system-ui);border-radius:var(--hyperpass-radius,999px);box-shadow:0 4px 16px rgba(0,0,0,.25)";
        const render = () => {
          const s = window.Hyperpass.session();
          b.textContent = s ? ("FID " + s.fid) : "Connect with Hyperpass";
        };
        b.onclick = async () => {
          if (window.Hyperpass.session()) {
            window.Hyperpass.disconnect(); render();
            return;
          }
          b.disabled = true; b.textContent = "Connecting...";
          try { await window.Hyperpass.connect(opts || {}); } catch (e) {}
          b.disabled = false; render();
        };
        render();
        document.body.appendChild(b);
      };
      if (document.body) mount();
      else document.addEventListener("DOMContentLoaded", mount);
    },
    comments(opts) {
      // parentUrl may be a string or a function re-evaluated on SPA
      // navigation, so one call survives client-side route changes
      // (Croptop: home -> post never reruns End-of-page code).
      let lastHref = "", lastParent = "";
      const resolveParent = () => {
        let u = typeof opts.parentUrl === "function" ? opts.parentUrl() : opts.parentUrl;
        u = String(u || location.href);
        // Croptop canonical post URL appends "/" after ?id=<uuid>;
        // that slash must not split the thread into a second parentUrl.
        return u.replace(/(\?[^#]*?)\/$/, "$1");
      };
      const findHost = () =>
        typeof opts.el === "string" ? document.querySelector(opts.el) : opts.el;
      const ensureHost = () => {
        let host = findHost();
        if (!host && typeof opts.el === "string" && opts.el[0] === "#" && document.body) {
          host = document.createElement("div");
          host.id = opts.el.slice(1);
          host.style.cssText = "max-width:720px;margin:40px auto;padding:0 16px;font:16px system-ui";
          document.body.appendChild(host);
        }
        return host;
      };
      const mount = async () => {
        const host = ensureHost();
        if (!host) return;
        const parentUrl = resolveParent();
        lastHref = location.href; lastParent = parentUrl;
        host.innerHTML = "";
        const list = document.createElement("div");
        const box = document.createElement("textarea");
        box.placeholder = "Comment on Hypersnap..."; box.maxLength = 320;
        box.style.cssText = "width:100%;box-sizing:border-box;padding:10px;font:inherit;background:var(--hyperpass-surface,transparent);color:inherit;border:1px solid var(--hyperpass-border,#ccc);border-radius:var(--hyperpass-radius,8px)";
        const post = document.createElement("button");
        post.textContent = "Post comment";
        post.style.cssText = "margin-top:8px;padding:10px 16px;cursor:pointer;background:var(--hyperpass-bg,#111827);color:var(--hyperpass-on-bg,#fff);border:1px solid var(--hyperpass-border,transparent);border-radius:var(--hyperpass-radius,8px);font:inherit";
        const refresh = document.createElement("button");
        refresh.textContent = "Refresh";
        refresh.style.cssText = "margin-top:8px;margin-left:8px;padding:10px 16px;cursor:pointer;background:transparent;color:inherit;border:1px solid var(--hyperpass-border,#ccc);border-radius:var(--hyperpass-radius,8px);font:inherit";
        post.onclick = async () => {
          if (!box.value.trim()) return;
          post.disabled = true; post.textContent = "Posting...";
          try {
            if (!window.Hyperpass.session())
              await window.Hyperpass.connect({ app: opts.app, scopes: ["cast.publish"] });
            const existing = await window.Hyperpass.casts({ parentUrl }).catch(() => []);
            const root = existing.length ? existing[existing.length - 1] : null;
            await window.Hyperpass.request({ type: "cast.publish", app: opts.app,
              text: box.value.trim(),
              ...(root ? { parentFid: root.fid, parentHash: root.hash }
                       : { parentUrl }),
              embedUrl: opts.embedUrl || location.href });
            box.value = ""; await load();
          } catch (e) { post.textContent = "Failed, retry"; }
          post.disabled = false;
          if (post.textContent === "Posting...") post.textContent = "Post comment";
        };
        const load = async () => {
          let casts = await window.Hyperpass.casts({ parentUrl }).catch(() => []);
          const seen = new Set(casts.map(c => c.hash));
          let frontier = casts.slice();
          for (let depth = 0; depth < 5 && frontier.length; depth++) {
            const next = [];
            for (const parent of frontier) {
              const replies = await window.Hyperpass.casts(
                { parentFid: parent.fid, parentHash: parent.hash }).catch(() => []);
              for (const r of replies) if (!seen.has(r.hash)) {
                seen.add(r.hash); casts.push(r); next.push(r);
              }
            }
            frontier = next;
          }
          list.innerHTML = casts.length ? "" : "<p>No comments yet.</p>";
          const byHash = new Map(casts.map(c => [c.hash, c]));
          const kids = new Map();
          for (const c of casts) {
            const key = c.parentHash && byHash.has(c.parentHash) ? c.parentHash : "root";
            if (!kids.has(key)) kids.set(key, []);
            kids.get(key).push(c);
          }
          for (const arr of kids.values()) arr.sort((a, b) => a.timestamp - b.timestamp);
          const sorted = [];
          const walk = key => { for (const c of kids.get(key) || []) { sorted.push(c); walk(c.hash); } };
          walk("root");
          for (const c of sorted) {
            const d = document.createElement("div");
            const depthOf = cast => {
              let dpt = 0, cur = cast;
              while (cur && cur.parentHash && dpt < 5) {
                cur = casts.find(x => x.hash === cur.parentHash);
                if (cur) dpt++;
              }
              return dpt;
            };
            d.style.cssText = "padding:8px 0;border-bottom:1px solid var(--hyperpass-border,#ddd);margin-left:" +
              (depthOf(c) * 24) + "px";
            const who = document.createElement("b"); who.textContent = "FID " + c.fid;
            const avatar = document.createElement("img");
            avatar.style.cssText = "width:28px;height:28px;border-radius:50%;vertical-align:middle;margin-right:8px;object-fit:cover";
            avatar.alt = "";
            window.Hyperpass.request({ type: "profile.read", fid: c.fid }).then(pr => {
              const prof = (pr && pr.profile) || {};
              if (prof.pfp) avatar.src = prof.pfp;
              if (prof.display) who.textContent = prof.display;
            }).catch(() => {});
            const when = document.createElement("span");
            when.style.cssText = "opacity:.6;font-size:.85em;margin-left:8px";
            const secs = Math.max(0, Date.now() / 1000 - (c.timestamp + 1609459200));
            when.textContent = secs < 60 ? "just now" :
              secs < 3600 ? Math.floor(secs / 60) + "m ago" :
              secs < 86400 ? Math.floor(secs / 3600) + "h ago" :
              new Date((c.timestamp + 1609459200) * 1000).toLocaleDateString();
            const txt = document.createElement("div");
            txt.textContent = c.text.replace(/https?:\/\/\S+/g, "[external link]");
            d.append(avatar, who, when, txt); list.appendChild(d);
          }
        };
        const gate = () => {
          const connected = !!window.Hyperpass.session();
          box.disabled = !connected;
          post.disabled = !connected;
          box.placeholder = connected ? "Comment on Hypersnap..." : "Connect to comment";
          post.textContent = connected ? "Post comment" : "Connect to comment";
        };
        window.Hyperpass.onChange(gate);
        refresh.onclick = async () => { refresh.disabled = true; await load(); refresh.disabled = false; };
        host.append(list, box, post, refresh);
        gate();
        await load();
      };
      const start = () => {
        mount();
        if (opts.watch === false) return;
        setInterval(() => {
          if (location.href !== lastHref || !findHost() ||
              resolveParent() !== lastParent) mount();
        }, 1000);
      };
      if (document.body) start();
      else document.addEventListener("DOMContentLoaded", start);
    },
    onChange(fn) {
      const h = e => fn(e.detail.session);
      window.addEventListener("hyperpass-change", h);
      return () => window.removeEventListener("hyperpass-change", h);
    },
    bar(opts) {
      opts = opts || {};
      const host = opts.el || document.body;
      const wrap = document.createElement("span");
      wrap.style.cssText = "display:inline-flex;gap:8px;align-items:center";
      const main = document.createElement("button");
      const settings = document.createElement("button");
      settings.textContent = "Settings";
      const style = "padding:8px 12px;border:1px solid var(--hyperpass-border,#ddd);" +
        "background:var(--hyperpass-surface,#fff);color:var(--hyperpass-fg,#111);" +
        "border-radius:var(--hyperpass-radius,6px);font:14px system-ui;cursor:pointer";
      main.style.cssText = style; settings.style.cssText = style;
      const render = sess => {
        main.textContent = sess ? "Disconnect" : "Connect";
        settings.style.display = sess ? "" : "none";
      };
      render(window.Hyperpass.session());
      window.Hyperpass.onChange(render);
      main.onclick = async () => {
        if (window.Hyperpass.session()) { window.Hyperpass.disconnect(); return; }
        main.disabled = true; main.textContent = "Connecting…";
        try { await window.Hyperpass.connect({ app: opts.app, scopes: opts.scopes || [] }); }
        catch (e) {}
        main.disabled = false; render(window.Hyperpass.session());
      };
      settings.onclick = () => window.Hyperpass.account({ sections: opts.sections });
      wrap.append(main, settings);
      host.appendChild(wrap);
      return wrap;
    },
    account(opts) {
      const theme = btoa(JSON.stringify(hostTheme())).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
      const secs = opts && opts.sections ? "&sections=" + opts.sections.join(",") : "";
      const w = window.open(origin + "/auth.html#account=1&theme=" + theme + secs, "hyperpass-account",
        "width=480,height=760");
      return w;
    },
    disconnect() { try { localStorage.removeItem(SESSION_KEY); } catch (e) {} emitChange(); },
    async connect(opts) {
      const identity = await request({ type: "identity.read",
        app: (opts && opts.app) || location.hostname,
        scopes: (opts && opts.scopes) || [] });
      try { localStorage.setItem(SESSION_KEY,
        JSON.stringify({ origin, identity, at: Date.now() })); } catch (e) {}
      emitChange();
      return identity;
    },
    async request(req) {
      const direct = await directRequest(req).catch(() => null);
      if (direct) return direct;
      // Public reads skip the popup entirely.
      if (req && req.type === "profile.read") {
        const r = await fetch(origin + "/api/profile?fid=" + encodeURIComponent(req.fid));
        if (!r.ok) throw new Error("profile read failed");
        return { fid: req.fid, profile: (await r.json()).profile || {} };
      }
      // Authorize only: popup grants signer, app executes direct.
      await window.Hyperpass.connect({ app: req.app, scopes: [req.type] });
      const retry = await directRequest(req).catch(() => null);
      if (retry) return retry;
      throw new Error("authorization granted, action failed");
    },
  };
})();
