// Presentation only. Never interpolate caller-provided values into a stylesheet.
(() => {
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
