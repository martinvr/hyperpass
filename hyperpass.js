/* Hyperpass SDK — Sign in with Hypersnap as a script tag.
   Usage:
     <script src="https://hyperpass.castrater.xyz/hyperpass.js"></script>
     const id = await Hyperpass.connect({ app: "my-game" });
     await Hyperpass.request({ type: "cast.publish", text: "hello" });
     const proof = await Hyperpass.request({ type: "score.sign", game: "my-game", score: 123 });
   Self-host: Hyperpass.configure({ origin: "https://pass.example.com", node: "https://haatz.quilibrium.com" });
   The app never sees keys. The popup is the trust boundary. */
(function () {
  "use strict";
  let origin = "https://hyperpass.castrater.xyz";
  const MARK_SVG = "<svg width=\"24\" height=\"24\" aria-hidden=\"true\" focusable=\"false\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 100 100\">\n  <rect width=\"100\" height=\"100\" rx=\"16\" fill=\"#111318\"/>\n  <g stroke=\"#fff\" stroke-width=\"3.4\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n    <path d=\"M30 21 V28 L41 37\"/>\n    <path d=\"M70 21 V28 L59 37\"/>\n    <path d=\"M20 37 L28 45 H39\"/>\n    <path d=\"M80 37 L72 45 H61\"/>\n    <path d=\"M44 56 H29 L22 63\"/>\n    <path d=\"M56 56 H71 L78 63\"/>\n    <path d=\"M42 64 L32 74 V79\"/>\n    <path d=\"M58 64 L68 74 V79\"/>\n  </g>\n  <path fill=\"#fff\" fill-rule=\"evenodd\" d=\"M50 21a15 15 0 0 1 8.1 27.7L61 74a3.5 3.5 0 0 1-3.5 4h-20A3.5 3.5 0 0 1 34 74l2.9-25.3A15 15 0 0 1 50 21Z M47.6 78V59a2.4 2.4 0 1 1 4.8 0v19Z\"/>\n  <g fill=\"#111318\" stroke=\"#fff\" stroke-width=\"3.2\">\n    <circle cx=\"30\" cy=\"16\" r=\"4.6\"/><circle cx=\"70\" cy=\"16\" r=\"4.6\"/>\n    <circle cx=\"16\" cy=\"34\" r=\"4.6\"/><circle cx=\"84\" cy=\"34\" r=\"4.6\"/>\n    <circle cx=\"18\" cy=\"60\" r=\"4.6\"/><circle cx=\"82\" cy=\"60\" r=\"4.6\"/>\n    <circle cx=\"32\" cy=\"84\" r=\"4.6\"/><circle cx=\"68\" cy=\"84\" r=\"4.6\"/>\n  </g>\n</svg>";
  const MARK_SVG_INVERSE = "<svg width=\"24\" height=\"24\" aria-hidden=\"true\" focusable=\"false\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 100 100\">\n  <g stroke=\"#111318\" stroke-width=\"3.4\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n    <path d=\"M30 21 V28 L41 37\"/>\n    <path d=\"M70 21 V28 L59 37\"/>\n    <path d=\"M20 37 L28 45 H39\"/>\n    <path d=\"M80 37 L72 45 H61\"/>\n    <path d=\"M44 56 H29 L22 63\"/>\n    <path d=\"M56 56 H71 L78 63\"/>\n    <path d=\"M42 64 L32 74 V79\"/>\n    <path d=\"M58 64 L68 74 V79\"/>\n  </g>\n  <path fill=\"#111318\" fill-rule=\"evenodd\" d=\"M50 21a15 15 0 0 1 8.1 27.7L61 74a3.5 3.5 0 0 1-3.5 4h-20A3.5 3.5 0 0 1 34 74l2.9-25.3A15 15 0 0 1 50 21Z M47.6 78V59a2.4 2.4 0 1 1 4.8 0v19Z\"/>\n  <g fill=\"none\" stroke=\"#111318\" stroke-width=\"3.2\">\n    <circle cx=\"30\" cy=\"16\" r=\"4.6\"/><circle cx=\"70\" cy=\"16\" r=\"4.6\"/>\n    <circle cx=\"16\" cy=\"34\" r=\"4.6\"/><circle cx=\"84\" cy=\"34\" r=\"4.6\"/>\n    <circle cx=\"18\" cy=\"60\" r=\"4.6\"/><circle cx=\"82\" cy=\"60\" r=\"4.6\"/>\n    <circle cx=\"32\" cy=\"84\" r=\"4.6\"/><circle cx=\"68\" cy=\"84\" r=\"4.6\"/>\n  </g>\n</svg>";
  let node = "https://hypersnap.castrater.xyz";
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
    req = { ...req, node, theme: req.theme || hostTheme() };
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
    configure(opts) {
      if (opts && opts.origin) origin = opts.origin.replace(/\/$/, "");
      if (opts && opts.node) node = opts.node.replace(/\/$/, "");
    },
    // Public reads go straight to a Hypersnap node REST API, never
    // through the Hyperpass relay. Any node works; configure({node}).
    async node(path) {
      const r = await fetch(node + (path[0] === "/" ? path : "/" + path));
      if (!r.ok) throw new Error("node read failed " + r.status);
      return r.json();
    },
    session() {
      try {
        const s = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
        return s && s.origin === origin ? s.identity : null;
      } catch (e) { return null; }
    },
    async casts(opts) {
      const q = new URLSearchParams({ pageSize: "50", reverse: "true" });
      if (opts && opts.parentUrl) q.set("url", opts.parentUrl);
      else if (opts && opts.parentFid) {
        q.set("fid", opts.parentFid);
        q.set("hash", String(opts.parentHash).startsWith("0x") ? opts.parentHash : "0x" + opts.parentHash);
      } else throw new Error("parentUrl or parentFid+parentHash required");
      const j = await window.Hyperpass.node("/v1/castsByParent?" + q.toString());
      return (j.messages || []).map(m => {
        const b = (m.data && m.data.castAddBody) || {};
        const parent = b.parentCastId || null;
        return { fid: String(m.data.fid), hash: String(m.hash).replace(/^0x/, ""),
          text: b.text || "", timestamp: m.data.timestamp,
          parentFid: parent ? String(parent.fid) : null,
          parentHash: parent ? String(parent.hash).replace(/^0x/, "") : null,
          parentUrl: b.parentUrl || null };
      });
    },
    button(opts) {
      opts = opts || {};
      const mount = () => {
        if (!opts.el && document.getElementById("hyperpass-btn")) return;
        const wrap = document.createElement("span");
        wrap.style.cssText = "position:relative;display:inline-flex";
        const b = document.createElement("button");
        if (!opts.el) b.id = "hyperpass-btn";
        b.type = "button";
        b.style.cssText = (opts.el ? "" : "position:fixed;right:16px;bottom:16px;z-index:99999;") +
          "display:inline-flex;gap:10px;align-items:center;padding:10px 16px;" +
          "border:1px solid var(--hyperpass-border,#dadce0);cursor:pointer;" +
          "background:var(--hyperpass-surface,#fff);color:var(--hyperpass-fg,#1f1f1f);" +
          "font:500 15px var(--hyperpass-font,system-ui);border-radius:var(--hyperpass-radius,999px);" +
          "box-shadow:0 1px 3px rgba(0,0,0,.18)";
        const menu = document.createElement("div");
        menu.style.cssText = "display:none;position:absolute;right:0;top:calc(100% + 8px);z-index:100000;" +
          "min-width:210px;padding:6px;background:var(--hyperpass-surface,#fff);color:var(--hyperpass-fg,#1f1f1f);" +
          "border:1px solid var(--hyperpass-border,#dadce0);border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.22);" +
          "font:14px var(--hyperpass-font,system-ui)";
        const mark = () => {
          const m = document.createElement("span");
          m.setAttribute("aria-hidden", "true");
          m.style.cssText = "display:inline-flex;width:24px;height:24px;border-radius:6px;overflow:hidden;flex:none";
          const mode = opts.mark || "dark";
          const inverse = mode === "light" ||
            (mode === "auto" && matchMedia("(prefers-color-scheme: light)").matches);
          m.innerHTML = inverse ? MARK_SVG_INVERSE : MARK_SVG;
          return m;
        };
        const avatar = sess => {
          const img = document.createElement("img");
          img.alt = "";
          img.style.cssText = "width:26px;height:26px;border-radius:50%;object-fit:cover;flex:none;background:#eee";
          if (sess.pfp) img.src = sess.pfp;
          else window.Hyperpass.request({ type: "profile.read", fid: sess.fid })
            .then(r => { if (r.profile.pfp) img.src = r.profile.pfp; }).catch(() => {});
          return img;
        };
        const item = (label, fn) => {
          const x = document.createElement("button");
          x.type = "button"; x.textContent = label;
          x.style.cssText = "display:block;width:100%;text-align:left;padding:10px 12px;border:0;" +
            "background:transparent;color:inherit;font:inherit;border-radius:8px;cursor:pointer";
          x.onmouseenter = () => x.style.background = "rgba(127,127,127,.14)";
          x.onmouseleave = () => x.style.background = "transparent";
          x.onclick = () => { menu.style.display = "none"; fn(); };
          return x;
        };
        const connect = async () => {
          b.disabled = true;
          try { await window.Hyperpass.connect({ app: opts.app, scopes: opts.scopes || [],
            prompt: "select_account" }); } catch (e) {}
          b.disabled = false; render(window.Hyperpass.session());
        };
        const render = sess => {
          b.innerHTML = ""; menu.innerHTML = "";
          if (!sess) {
            b.append(mark(), document.createTextNode(opts.label || "Sign in with Hyperpass"));
            b.title = "Sign in with your Hypersnap account";
            menu.style.display = "none";
            return;
          }
          const name = document.createElement("span");
          name.textContent = sess.displayName || "FID " + sess.fid;
          const chev = document.createElement("span");
          chev.textContent = "\u25be"; chev.setAttribute("aria-hidden", "true");
          b.append(avatar(sess), name, chev);
          b.title = "FID " + sess.fid;
          const head = document.createElement("div");
          head.style.cssText = "padding:10px 12px;opacity:.75;font-size:.9em";
          head.textContent = (sess.displayName || "Hypersnap account") + " \u00b7 FID " + sess.fid;
          menu.append(head,
            item("Switch account", connect),
            item("Settings", () => window.Hyperpass.account({ sections: opts.sections })),
            item("Disconnect", () => window.Hyperpass.disconnect()));
        };
        b.onclick = () => {
          if (!window.Hyperpass.session()) { connect(); return; }
          menu.style.display = menu.style.display === "none" ? "block" : "none";
        };
        document.addEventListener("click", e => {
          if (!wrap.contains(e.target)) menu.style.display = "none";
        });
        render(window.Hyperpass.session());
        window.Hyperpass.onChange(render);
        wrap.append(b, menu);
        (opts.el || document.body).appendChild(wrap);
        // SPA hosts rerender body and can drop the mount point. Put it
        // back rather than vanishing until reload.
        setInterval(() => {
          if (opts.el && !opts.el.isConnected) document.body.appendChild(opts.el);
          else if (!wrap.isConnected) (opts.el || document.body).appendChild(wrap);
        }, 1000);
        return wrap;
      };
      if (document.body) return mount();
      document.addEventListener("DOMContentLoaded", mount);
    },
    identityChip(el, opts) {
      opts = opts || {};
      const render = sess => {
        el.innerHTML = "";
        el.style.cssText = "display:inline-flex;gap:8px;align-items:center;font:14px var(--hyperpass-font,system-ui);color:var(--hyperpass-fg,inherit)";
        if (!sess) { el.textContent = opts.signedOut || "Not connected"; return; }
        const img = document.createElement("img");
        img.alt = "";
        img.style.cssText = "width:26px;height:26px;border-radius:50%;object-fit:cover;background:#eee";
        if (sess.pfp) img.src = sess.pfp;
        else window.Hyperpass.request({ type: "profile.read", fid: sess.fid })
          .then(r => { if (r.profile.pfp) img.src = r.profile.pfp; }).catch(() => {});
        const label = document.createElement("span");
        label.textContent = (opts.prefix ? opts.prefix + " " : "") +
          (sess.displayName || "FID " + sess.fid) + " \u00b7 FID " + sess.fid;
        el.append(img, label);
      };
      render(window.Hyperpass.session());
      return window.Hyperpass.onChange(render);
    },
    onChange(fn) {
      const h = e => fn(e.detail.session);
      window.addEventListener("hyperpass-change", h);
      return () => window.removeEventListener("hyperpass-change", h);
    },
    bar(opts) {
      // Standard affordance, inline. Kept for compatibility: one
      // Sign in with Hyperpass button, account menu when connected.
      return window.Hyperpass.button(opts || {});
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
        scopes: (opts && opts.scopes) || [],
        prompt: (opts && opts.prompt) || null });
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
        const j = await window.Hyperpass.node(
          "/v1/userDataByFid?fid=" + encodeURIComponent(req.fid));
        const names = { USER_DATA_TYPE_PFP: "pfp", USER_DATA_TYPE_DISPLAY: "display",
          USER_DATA_TYPE_BIO: "bio", USER_DATA_TYPE_URL: "url",
          USER_DATA_TYPE_USERNAME: "username", USER_DATA_TYPE_LOCATION: "location",
          USER_DATA_TYPE_TWITTER: "twitter", USER_DATA_TYPE_GITHUB: "github",
          USER_DATA_TYPE_BANNER: "banner" };
        const profile = {};
        for (const m of j.messages || []) {
          const b = m.data && m.data.userDataBody;
          if (b) profile[names[b.type] || b.type] = b.value;
        }
        return { fid: req.fid, profile };
      }
      // Authorize only: popup grants signer, app executes direct.
      await window.Hyperpass.connect({ app: req.app, scopes: [req.type] });
      const retry = await directRequest(req).catch(() => null);
      if (retry) return retry;
      throw new Error("authorization granted, action failed");
    },
  };
})();
