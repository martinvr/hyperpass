// Presentation only. Never interpolate caller-provided values into a stylesheet.
(() => {
  document.addEventListener("DOMContentLoaded", () => {
    const header = document.getElementById("passHeader");
    if (!header) return;
    header.innerHTML = `<header class="pass-brand">
<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
<path d="M5 2h5l-2 8h6l2-8h5l-5 20h-5l2-8H7l-2 8H0z" transform="translate(1 0)"/></svg>
Hyperpass
<span class="pass-host"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/></svg><span id="passHost"></span></span>
</header>
<div class="pass-art" aria-hidden="true">
<svg viewBox="0 0 320 116" fill="none" stroke="currentColor" stroke-linecap="round">
<g opacity=".23">
<path d="M4 58h312" stroke-dasharray="1 6"/>
<circle cx="160" cy="58" r="52" stroke-dasharray="1 5"/>
<circle cx="160" cy="58" r="44"/>
<path d="M76 37h30m108 0h30M76 79h30m108 0h30" stroke-dasharray="1 5"/>
</g>
<g fill="currentColor" stroke="none"><circle cx="108" cy="58" r="2.5"/><circle cx="212" cy="58" r="2.5"/>
<path d="m88 31 1.6 4.4L94 37l-4.4 1.6L88 43l-1.6-4.4L82 37l4.4-1.6zM232 72l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/></g>
<rect class="pass-tile" x="125" y="23" width="70" height="70" rx="22" stroke="none"/>
<g class="pass-glyph" stroke-width="3.1" stroke-linejoin="round">
<path d="M141 55a19 19 0 0 1 37-6M141 62v-1m4 10c3-4 3-10 3-15a12 12 0 0 1 24 0M151 76c4-5 4-13 4-20a5 5 0 0 1 10 0v3M160 63c0 5-1 11-3 15M165 72l-1 5"/>
<circle cx="176" cy="62" r="5"/><path d="M176 67v11m0-4h4"/>
</g></svg></div>`;
    document.getElementById("passHost").textContent = location.hostname;
  }, { once: true });

  function decode(value) {
    return JSON.parse(atob(value.replace(/-/g, "+").replace(/_/g, "/")));
  }

  function readTheme() {
    const params = new URLSearchParams(location.hash.slice(1));
    if (params.has("sdk")) return decode(params.get("sdk")).theme;
    const value = params.get("theme");
    if (value) return value.startsWith("{") ? JSON.parse(value) : decode(value);
  }

  function applyTheme() {
    const root = document.documentElement;
    if (location.hostname === "pass.onchain.cooking") {
      const caller = new URL(document.referrer).origin;
      if (!["https://rooms.onchain.cooking", "https://vibeshift.onchain.cooking"].includes(caller)) return;
    }
    const theme = readTheme();
    if (!theme || typeof theme !== "object") return;
    const colors = { page: "page", surface: "surface", fg: "fg", secondary: "secondary",
      border: "border", bg: "bg", onBg: "on-bg", accent: "accent" };
    for (const [field, token] of Object.entries(colors)) {
      const color = theme[field];
      if (typeof color === "string" && /^(#[\da-f]{3,8}|rgba?\([\d.,% /]+\))$/i.test(color) &&
          CSS.supports("color", color)) root.style.setProperty("--hp-" + token, color);
    }
    if (!root.style.getPropertyValue("--hp-fg") || !root.style.getPropertyValue("--hp-surface")) return;
    if (typeof theme.radius === "string" && /^(0|\d{1,2}(\.\d+)?(px|rem))$/.test(theme.radius))
      root.style.setProperty("--hp-radius", theme.radius);
    if (typeof theme.font === "string" && /^[\w ,"'-]{1,200}$/.test(theme.font) &&
        CSS.supports("font-family", theme.font)) root.style.setProperty("--hp-font", theme.font);
    root.setAttribute("data-pass-theme", "");
  }

  try { applyTheme(); } catch { /* Missing referrers and malformed fragments use the default theme. */ }
})();
