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
  const MARK_SVG = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1024 1024\" width=\"24\" height=\"24\" aria-hidden=\"true\" focusable=\"false\">\n  <path d=\"M 254 161 L 247 167 L 241 175 L 236 187 L 235 202 L 237 212 L 244 225 L 253 234 L 267 241 L 267 313 L 270 321 L 339 389 L 345 391 L 371 392 L 372 394 L 373 408 L 376 421 L 387 451 L 384 452 L 376 451 L 360 452 L 303 451 L 285 452 L 220 386 L 225 373 L 225 357 L 221 345 L 213 334 L 207 329 L 198 324 L 188 321 L 174 321 L 169 322 L 156 328 L 146 337 L 139 349 L 136 364 L 138 378 L 143 389 L 154 401 L 167 408 L 183 410 L 197 407 L 200 405 L 203 405 L 272 474 L 276 476 L 406 476 L 419 489 L 435 501 L 432 509 L 432 513 L 425 537 L 277 537 L 272 539 L 202 609 L 190 604 L 172 604 L 168 605 L 159 609 L 153 613 L 143 624 L 139 632 L 137 639 L 137 657 L 139 664 L 143 672 L 153 683 L 165 690 L 172 692 L 189 692 L 199 689 L 210 682 L 218 673 L 223 663 L 225 656 L 225 640 L 220 626 L 284 562 L 419 564 L 404 621 L 346 622 L 339 624 L 277 685 L 269 694 L 267 700 L 266 783 L 264 783 L 253 789 L 243 799 L 237 811 L 235 821 L 235 829 L 237 839 L 243 851 L 253 861 L 264 867 L 271 869 L 288 869 L 298 866 L 306 861 L 318 848 L 321 842 L 324 831 L 324 819 L 321 808 L 318 802 L 311 793 L 303 787 L 292 782 L 292 706 L 351 647 L 397 648 L 393 667 L 388 683 L 387 691 L 371 750 L 372 763 L 375 769 L 382 776 L 387 779 L 396 781 L 498 781 L 498 615 L 500 609 L 504 605 L 508 603 L 515 603 L 519 605 L 523 609 L 525 614 L 525 781 L 626 781 L 633 780 L 641 776 L 647 770 L 650 765 L 652 759 L 652 751 L 626 651 L 627 647 L 672 647 L 731 706 L 731 781 L 729 783 L 721 786 L 714 791 L 709 796 L 703 805 L 699 817 L 699 833 L 701 840 L 709 854 L 714 859 L 725 866 L 735 869 L 752 869 L 759 867 L 767 863 L 771 860 L 781 849 L 787 835 L 788 821 L 786 811 L 779 798 L 770 789 L 756 782 L 756 699 L 752 691 L 684 624 L 677 622 L 620 622 L 618 620 L 617 612 L 615 608 L 614 600 L 605 568 L 605 562 L 739 562 L 803 627 L 798 640 L 798 657 L 801 666 L 808 677 L 814 683 L 820 687 L 829 691 L 833 692 L 851 692 L 855 691 L 864 687 L 870 683 L 877 676 L 884 664 L 886 657 L 886 639 L 884 632 L 877 620 L 870 613 L 855 605 L 851 604 L 834 604 L 821 609 L 751 539 L 747 537 L 597 536 L 588 501 L 604 489 L 617 476 L 747 476 L 750 475 L 820 405 L 823 405 L 829 408 L 840 410 L 855 408 L 866 403 L 870 400 L 880 389 L 885 378 L 887 365 L 885 352 L 881 343 L 871 331 L 862 325 L 849 321 L 835 321 L 827 323 L 813 331 L 808 336 L 801 347 L 798 357 L 798 373 L 803 387 L 789 402 L 737 452 L 672 451 L 671 452 L 647 451 L 636 452 L 634 450 L 639 442 L 646 424 L 650 407 L 652 391 L 677 391 L 684 389 L 739 335 L 754 319 L 756 313 L 757 240 L 767 236 L 778 226 L 781 222 L 787 208 L 788 201 L 787 188 L 785 182 L 779 171 L 770 162 L 759 156 L 753 154 L 741 153 L 730 155 L 721 159 L 709 169 L 703 178 L 699 191 L 699 205 L 701 213 L 705 221 L 713 231 L 718 235 L 731 241 L 731 307 L 730 309 L 672 366 L 651 365 L 647 344 L 641 327 L 634 313 L 621 294 L 615 287 L 600 273 L 579 259 L 559 250 L 536 244 L 516 242 L 493 243 L 470 248 L 456 253 L 444 259 L 428 269 L 417 278 L 406 289 L 390 311 L 379 334 L 373 356 L 373 361 L 371 366 L 351 366 L 292 308 L 293 240 L 295 240 L 306 234 L 316 224 L 321 215 L 324 204 L 324 192 L 321 181 L 316 172 L 310 165 L 300 158 L 293 155 L 281 153 L 270 154 L 261 157 Z M 741 805 L 749 806 L 755 809 L 759 813 L 763 821 L 763 828 L 760 836 L 752 843 L 746 845 L 740 845 L 733 842 L 726 835 L 724 830 L 724 820 L 726 815 L 733 808 Z M 278 805 L 286 806 L 290 808 L 296 814 L 299 820 L 299 830 L 296 836 L 290 842 L 282 845 L 277 845 L 269 842 L 263 836 L 260 829 L 260 821 L 263 814 L 271 807 Z M 840 628 L 848 629 L 854 632 L 859 638 L 862 646 L 861 654 L 857 661 L 852 665 L 844 668 L 836 667 L 829 663 L 823 654 L 822 648 L 823 642 L 825 638 L 832 631 Z M 179 628 L 187 629 L 191 631 L 198 638 L 200 643 L 200 654 L 198 658 L 191 665 L 183 668 L 175 667 L 169 664 L 163 657 L 161 651 L 161 645 L 165 636 L 169 632 Z M 836 346 L 847 346 L 852 348 L 859 355 L 861 359 L 862 367 L 859 375 L 854 381 L 846 385 L 838 385 L 833 383 L 827 378 L 823 371 L 822 364 L 825 355 L 832 348 Z M 187 346 L 191 348 L 198 355 L 200 360 L 200 371 L 196 378 L 191 382 L 184 385 L 177 385 L 172 383 L 165 377 L 161 369 L 161 362 L 164 355 L 169 349 L 175 346 L 181 345 Z M 740 178 L 746 178 L 754 181 L 760 187 L 763 194 L 763 202 L 759 210 L 752 216 L 745 218 L 737 217 L 733 215 L 726 208 L 724 203 L 724 193 L 726 188 L 733 181 Z M 277 178 L 282 178 L 290 181 L 296 187 L 299 193 L 299 203 L 296 209 L 288 216 L 281 218 L 274 217 L 268 214 L 263 209 L 260 202 L 260 194 L 263 187 L 269 181 Z\" fill=\"#ffffff\" fill-rule=\"evenodd\"/>\n</svg>";
  const MARK_SVG_INVERSE = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1024 1024\" width=\"24\" height=\"24\" aria-hidden=\"true\" focusable=\"false\">\n  <path d=\"M 254 161 L 247 167 L 241 175 L 236 187 L 235 202 L 237 212 L 244 225 L 253 234 L 267 241 L 267 313 L 270 321 L 339 389 L 345 391 L 371 392 L 372 394 L 373 408 L 376 421 L 387 451 L 384 452 L 376 451 L 360 452 L 303 451 L 285 452 L 220 386 L 225 373 L 225 357 L 221 345 L 213 334 L 207 329 L 198 324 L 188 321 L 174 321 L 169 322 L 156 328 L 146 337 L 139 349 L 136 364 L 138 378 L 143 389 L 154 401 L 167 408 L 183 410 L 197 407 L 200 405 L 203 405 L 272 474 L 276 476 L 406 476 L 419 489 L 435 501 L 432 509 L 432 513 L 425 537 L 277 537 L 272 539 L 202 609 L 190 604 L 172 604 L 168 605 L 159 609 L 153 613 L 143 624 L 139 632 L 137 639 L 137 657 L 139 664 L 143 672 L 153 683 L 165 690 L 172 692 L 189 692 L 199 689 L 210 682 L 218 673 L 223 663 L 225 656 L 225 640 L 220 626 L 284 562 L 419 564 L 404 621 L 346 622 L 339 624 L 277 685 L 269 694 L 267 700 L 266 783 L 264 783 L 253 789 L 243 799 L 237 811 L 235 821 L 235 829 L 237 839 L 243 851 L 253 861 L 264 867 L 271 869 L 288 869 L 298 866 L 306 861 L 318 848 L 321 842 L 324 831 L 324 819 L 321 808 L 318 802 L 311 793 L 303 787 L 292 782 L 292 706 L 351 647 L 397 648 L 393 667 L 388 683 L 387 691 L 371 750 L 372 763 L 375 769 L 382 776 L 387 779 L 396 781 L 498 781 L 498 615 L 500 609 L 504 605 L 508 603 L 515 603 L 519 605 L 523 609 L 525 614 L 525 781 L 626 781 L 633 780 L 641 776 L 647 770 L 650 765 L 652 759 L 652 751 L 626 651 L 627 647 L 672 647 L 731 706 L 731 781 L 729 783 L 721 786 L 714 791 L 709 796 L 703 805 L 699 817 L 699 833 L 701 840 L 709 854 L 714 859 L 725 866 L 735 869 L 752 869 L 759 867 L 767 863 L 771 860 L 781 849 L 787 835 L 788 821 L 786 811 L 779 798 L 770 789 L 756 782 L 756 699 L 752 691 L 684 624 L 677 622 L 620 622 L 618 620 L 617 612 L 615 608 L 614 600 L 605 568 L 605 562 L 739 562 L 803 627 L 798 640 L 798 657 L 801 666 L 808 677 L 814 683 L 820 687 L 829 691 L 833 692 L 851 692 L 855 691 L 864 687 L 870 683 L 877 676 L 884 664 L 886 657 L 886 639 L 884 632 L 877 620 L 870 613 L 855 605 L 851 604 L 834 604 L 821 609 L 751 539 L 747 537 L 597 536 L 588 501 L 604 489 L 617 476 L 747 476 L 750 475 L 820 405 L 823 405 L 829 408 L 840 410 L 855 408 L 866 403 L 870 400 L 880 389 L 885 378 L 887 365 L 885 352 L 881 343 L 871 331 L 862 325 L 849 321 L 835 321 L 827 323 L 813 331 L 808 336 L 801 347 L 798 357 L 798 373 L 803 387 L 789 402 L 737 452 L 672 451 L 671 452 L 647 451 L 636 452 L 634 450 L 639 442 L 646 424 L 650 407 L 652 391 L 677 391 L 684 389 L 739 335 L 754 319 L 756 313 L 757 240 L 767 236 L 778 226 L 781 222 L 787 208 L 788 201 L 787 188 L 785 182 L 779 171 L 770 162 L 759 156 L 753 154 L 741 153 L 730 155 L 721 159 L 709 169 L 703 178 L 699 191 L 699 205 L 701 213 L 705 221 L 713 231 L 718 235 L 731 241 L 731 307 L 730 309 L 672 366 L 651 365 L 647 344 L 641 327 L 634 313 L 621 294 L 615 287 L 600 273 L 579 259 L 559 250 L 536 244 L 516 242 L 493 243 L 470 248 L 456 253 L 444 259 L 428 269 L 417 278 L 406 289 L 390 311 L 379 334 L 373 356 L 373 361 L 371 366 L 351 366 L 292 308 L 293 240 L 295 240 L 306 234 L 316 224 L 321 215 L 324 204 L 324 192 L 321 181 L 316 172 L 310 165 L 300 158 L 293 155 L 281 153 L 270 154 L 261 157 Z M 741 805 L 749 806 L 755 809 L 759 813 L 763 821 L 763 828 L 760 836 L 752 843 L 746 845 L 740 845 L 733 842 L 726 835 L 724 830 L 724 820 L 726 815 L 733 808 Z M 278 805 L 286 806 L 290 808 L 296 814 L 299 820 L 299 830 L 296 836 L 290 842 L 282 845 L 277 845 L 269 842 L 263 836 L 260 829 L 260 821 L 263 814 L 271 807 Z M 840 628 L 848 629 L 854 632 L 859 638 L 862 646 L 861 654 L 857 661 L 852 665 L 844 668 L 836 667 L 829 663 L 823 654 L 822 648 L 823 642 L 825 638 L 832 631 Z M 179 628 L 187 629 L 191 631 L 198 638 L 200 643 L 200 654 L 198 658 L 191 665 L 183 668 L 175 667 L 169 664 L 163 657 L 161 651 L 161 645 L 165 636 L 169 632 Z M 836 346 L 847 346 L 852 348 L 859 355 L 861 359 L 862 367 L 859 375 L 854 381 L 846 385 L 838 385 L 833 383 L 827 378 L 823 371 L 822 364 L 825 355 L 832 348 Z M 187 346 L 191 348 L 198 355 L 200 360 L 200 371 L 196 378 L 191 382 L 184 385 L 177 385 L 172 383 L 165 377 L 161 369 L 161 362 L 164 355 L 169 349 L 175 346 L 181 345 Z M 740 178 L 746 178 L 754 181 L 760 187 L 763 194 L 763 202 L 759 210 L 752 216 L 745 218 L 737 217 L 733 215 L 726 208 L 724 203 L 724 193 L 726 188 L 733 181 Z M 277 178 L 282 178 L 290 181 L 296 187 L 299 193 L 299 203 L 296 209 L 288 216 L 281 218 L 274 217 L 268 214 L 263 209 L 260 202 L 260 194 L 263 187 L 269 181 Z\" fill=\"#121417\" fill-rule=\"evenodd\"/>\n</svg>";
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
          m.style.background = inverse ? "transparent" : "#111318";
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
