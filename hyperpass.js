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
      main.style.cssText = style; settings.style.cssText = style + ";display:inline-flex;gap:8px;align-items:center";
      const render = sess => {
        main.textContent = sess ? "Disconnect" : "Connect";
        settings.style.display = sess ? "" : "none";
        if (sess) {
          settings.innerHTML = "";
          const img = document.createElement("img");
          img.alt = ""; img.style.cssText = "width:22px;height:22px;border-radius:50%;object-fit:cover";
          if (sess.pfp) img.src = sess.pfp;
          else window.Hyperpass.request({ type: "profile.read", fid: sess.fid })
            .then(r => { if (r.profile.pfp) img.src = r.profile.pfp; }).catch(() => {});
          const label = document.createElement("span");
          label.textContent = (sess.displayName || "FID " + sess.fid) + " · Settings";
          settings.title = "FID " + sess.fid + " account settings";
          settings.append(img, label);
        }
      };
      render(window.Hyperpass.session());
      window.Hyperpass.onChange(render);
      main.onclick = async () => {
        if (window.Hyperpass.session()) { window.Hyperpass.disconnect(); return; }
        main.disabled = true; main.textContent = "Connecting…";
        try { await window.Hyperpass.connect({ app: opts.app, scopes: opts.scopes || [],
          prompt: "select_account" }); }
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
