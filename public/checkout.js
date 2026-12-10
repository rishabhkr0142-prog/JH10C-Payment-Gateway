(function () {
  "use strict";

  // Capture gateway origin from the script tag that loaded checkout.js.
  var currentScript =
    typeof document !== "undefined" ? document.currentScript : null;
  var DEFAULT_GATEWAY_ORIGIN = "";
  if (currentScript && currentScript.src) {
    try {
      DEFAULT_GATEWAY_ORIGIN = new URL(currentScript.src).origin;
    } catch (_) {
      DEFAULT_GATEWAY_ORIGIN = "";
    }
  }

  var activeOverlay = null;

  function isReducedMotion() {
    try {
      return (
        typeof window !== "undefined" &&
        window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      );
    } catch (_) {
      return false;
    }
  }

  function isMobileDevice() {
    if (typeof window === "undefined") return false;
    var narrow = window.innerWidth <= 640;
    var ua =
      typeof navigator !== "undefined" && navigator.userAgent
        ? navigator.userAgent
        : "";
    var mobileUa =
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
    return narrow || mobileUa;
  }

  function resolveTarget(options) {
    if (!options || typeof options !== "object") {
      return { error: "JH10CPay.open expects an options object." };
    }

    var fallbackOrigin =
      DEFAULT_GATEWAY_ORIGIN ||
      (typeof window !== "undefined" && window.location
        ? window.location.origin
        : "https://jh10cpay.online");

    if (typeof options.checkoutUrl === "string" && options.checkoutUrl.trim()) {
      try {
        var parsed = new URL(options.checkoutUrl.trim(), fallbackOrigin);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
          return { error: "Invalid checkoutUrl protocol." };
        }
        var parts = parsed.pathname.split("/").filter(Boolean);
        var payIdx = parts.indexOf("pay");
        var extractedId =
          payIdx >= 0 && parts[payIdx + 1] ? parts[payIdx + 1] : "";
        var finalOrderId =
          typeof options.orderId === "string" && options.orderId.trim()
            ? options.orderId.trim()
            : extractedId;
        if (!finalOrderId) {
          return { error: "Could not extract orderId from checkoutUrl." };
        }
        return {
          orderId: finalOrderId,
          gatewayOrigin: parsed.origin,
          hostedUrl: parsed.origin + "/pay/" + encodeURIComponent(finalOrderId),
        };
      } catch (_) {
        return { error: "Invalid checkoutUrl." };
      }
    }

    if (typeof options.orderId === "string" && options.orderId.trim()) {
      var oid = options.orderId.trim();
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(oid)) {
        return { error: "Invalid orderId format." };
      }
      return {
        orderId: oid,
        gatewayOrigin: fallbackOrigin,
        hostedUrl: fallbackOrigin + "/pay/" + encodeURIComponent(oid),
      };
    }

    return { error: "Provide orderId or checkoutUrl to JH10CPay.open()." };
  }

  function destroyActiveOverlay() {
    if (activeOverlay && typeof activeOverlay.cleanup === "function") {
      activeOverlay.cleanup();
    }
    activeOverlay = null;
  }

  function injectModalStyles() {
    if (typeof document === "undefined") return;
    if (document.getElementById("jh10cpay-modal-styles")) return;
    var style = document.createElement("style");
    style.id = "jh10cpay-modal-styles";
    style.textContent =
      ".jh10cpay-backdrop{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:12px;background:rgba(5,5,7,0.78);backdrop-filter:blur(6px);transition:opacity 180ms ease;}" +
      ".jh10cpay-dialog{position:relative;width:min(820px,95vw);max-height:calc(100dvh - 24px);display:flex;flex-direction:column;background:#0a0a0c;border:1px solid rgba(255,255,255,0.14);border-radius:18px;box-shadow:0 24px 64px rgba(0,0,0,0.65);overflow:hidden;}" +
      ".jh10cpay-confirm{display:none;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;background:#141418;border-bottom:1px solid rgba(255,255,255,0.12);color:#f5f5f7;font-family:system-ui,-apple-system,sans-serif;font-size:13px;}" +
      ".jh10cpay-confirm[data-open='true']{display:flex;flex-wrap:wrap;}" +
      ".jh10cpay-confirm-actions{display:flex;gap:8px;}" +
      ".jh10cpay-btn{min-height:36px;padding:0 12px;border-radius:8px;font-size:12px;font-weight:600;cursor:pointer;border:1px solid rgba(255,255,255,0.18);background:#1f1f24;color:#f5f5f7;}" +
      ".jh10cpay-btn-danger{background:#f5f5f7;color:#0a0a0c;border-color:#f5f5f7;}" +
      ".jh10cpay-frame{width:100%;flex:1 1 auto;height:min(560px,calc(100dvh - 32px));max-height:100%;min-height:0;border:0;display:block;background:#0a0a0c;}" +
      ".jh10cpay-success-overlay{position:absolute;inset:0;z-index:2;display:none;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:rgba(10,10,12,0.96);color:#f5f5f7;font-family:system-ui,-apple-system,sans-serif;text-align:center;padding:24px;}" +
      ".jh10cpay-success-overlay[data-open='true']{display:flex;}" +
      ".jh10cpay-check{width:52px;height:52px;border-radius:999px;background:rgba(34,197,94,0.16);border:1px solid rgba(34,197,94,0.45);display:flex;align-items:center;justify-content:center;color:#4ade80;}" +
      "@media (prefers-reduced-motion:reduce){.jh10cpay-backdrop{transition:none !important;backdrop-filter:none;}}";
    document.head.appendChild(style);
  }

  function openCheckout(options) {
    var target = resolveTarget(options);
    if (target.error) {
      if (options && typeof options.onFailure === "function") {
        options.onFailure({ reason: target.error });
      }
      throw new Error(target.error);
    }

    var orderId = target.orderId;
    var gatewayOrigin = target.gatewayOrigin;
    var hostedUrl = target.hostedUrl;

    var onSuccess =
      options && typeof options.onSuccess === "function"
        ? options.onSuccess
        : null;
    var onClose =
      options && typeof options.onClose === "function" ? options.onClose : null;
    var onFailure =
      options && typeof options.onFailure === "function"
        ? options.onFailure
        : null;

    // Mobile (<640px or mobile UA): perform standard full-page navigation so
    // UPI deep links work cleanly outside modal iframe constraints.
    if (isMobileDevice()) {
      window.location.assign(hostedUrl);
      return;
    }

    destroyActiveOverlay();
    injectModalStyles();

    var previousOverflow = document.body.style.overflow;
    var previousFocused =
      document.activeElement &&
      typeof document.activeElement.focus === "function"
        ? document.activeElement
        : null;
    document.body.style.overflow = "hidden";

    var backdrop = document.createElement("div");
    backdrop.className = "jh10cpay-backdrop";

    var dialog = document.createElement("div");
    dialog.className = "jh10cpay-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", "JH10CPAY.ONLINE UPI Checkout");
    dialog.setAttribute("tabindex", "-1");

    var confirmBar = document.createElement("div");
    confirmBar.className = "jh10cpay-confirm";
    confirmBar.setAttribute("role", "alertdialog");
    confirmBar.setAttribute("aria-label", "Confirm closing checkout");

    var confirmLabel = document.createElement("span");
    confirmLabel.textContent = "Close payment?";

    var confirmActions = document.createElement("div");
    confirmActions.className = "jh10cpay-confirm-actions";

    var continueBtn = document.createElement("button");
    continueBtn.type = "button";
    continueBtn.className = "jh10cpay-btn";
    continueBtn.textContent = "Continue paying";

    var confirmCloseBtn = document.createElement("button");
    confirmCloseBtn.type = "button";
    confirmCloseBtn.className = "jh10cpay-btn jh10cpay-btn-danger";
    confirmCloseBtn.textContent = "Yes, close";

    confirmActions.appendChild(continueBtn);
    confirmActions.appendChild(confirmCloseBtn);
    confirmBar.appendChild(confirmLabel);
    confirmBar.appendChild(confirmActions);

    var parentOrigin = window.location.origin;
    var iframeSrc =
      hostedUrl + "?embed=1&origin=" + encodeURIComponent(parentOrigin);

    var iframe = document.createElement("iframe");
    iframe.className = "jh10cpay-frame";
    iframe.src = iframeSrc;
    iframe.title = "JH10CPAY.ONLINE Checkout";
    iframe.setAttribute("referrerpolicy", "origin");

    var successOverlay = document.createElement("div");
    successOverlay.className = "jh10cpay-success-overlay";
    successOverlay.setAttribute("aria-live", "polite");

    var checkWrap = document.createElement("div");
    checkWrap.className = "jh10cpay-check";
    checkWrap.innerHTML =
      '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>';

    var successText = document.createElement("p");
    successText.style.margin = "0";
    successText.style.fontSize = "16px";
    successText.style.fontWeight = "600";
    successText.textContent = "Payment received";

    successOverlay.appendChild(checkWrap);
    successOverlay.appendChild(successText);

    dialog.appendChild(confirmBar);
    dialog.appendChild(iframe);
    dialog.appendChild(successOverlay);
    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);

    var closed = false;
    var terminalReached = false;
    var closeTimer = null;

    function showConfirmPrompt() {
      if (terminalReached) {
        finalizeClose("closed");
        return;
      }
      confirmBar.setAttribute("data-open", "true");
      continueBtn.focus();
    }

    function hideConfirmPrompt() {
      confirmBar.removeAttribute("data-open");
      dialog.focus();
    }

    function cleanup() {
      if (closed) return;
      closed = true;
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      window.removeEventListener("message", onMessage);
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      if (backdrop.parentNode) {
        backdrop.parentNode.removeChild(backdrop);
      }
      if (previousFocused) {
        try {
          previousFocused.focus();
        } catch (_) {}
      }
      if (activeOverlay && activeOverlay.cleanup === cleanup) {
        activeOverlay = null;
      }
    }

    function finalizeClose(reason) {
      cleanup();
      if (reason === "closed" && onClose) {
        onClose();
      }
    }

    function getFocusableInsideDialog() {
      var list = [dialog];
      if (confirmBar.getAttribute("data-open") === "true") {
        list.push(continueBtn, confirmCloseBtn);
      }
      list.push(iframe);
      return list;
    }

    function onKeyDown(event) {
      if (closed) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (confirmBar.getAttribute("data-open") === "true") {
          hideConfirmPrompt();
        } else {
          showConfirmPrompt();
        }
        return;
      }

      if (event.key === "Tab") {
        var focusables = getFocusableInsideDialog();
        var currentIndex = focusables.indexOf(document.activeElement);
        event.preventDefault();
        var nextIndex;
        if (event.shiftKey) {
          nextIndex =
            currentIndex <= 0 ? focusables.length - 1 : currentIndex - 1;
        } else {
          nextIndex =
            currentIndex === -1 || currentIndex >= focusables.length - 1
              ? 0
              : currentIndex + 1;
        }
        try {
          focusables[nextIndex].focus();
        } catch (_) {}
      }
    }

    function onMessage(event) {
      if (closed) return;
      // Strict origin, window source, and open orderId checks.
      if (event.source !== iframe.contentWindow) return;
      if (event.origin !== gatewayOrigin) return;
      var payload = event.data;
      if (
        !payload ||
        typeof payload !== "object" ||
        payload.source !== "jh10cpay" ||
        payload.orderId !== orderId
      ) {
        return;
      }

      if (payload.type === "closed") {
        finalizeClose("closed");
        return;
      }

      if (payload.type === "success") {
        terminalReached = true;
        successOverlay.setAttribute("data-open", "true");
        var delay = isReducedMotion() ? 0 : 750;
        closeTimer = setTimeout(function () {
          cleanup();
          // UI HINT ONLY: merchant server MUST still verify GET /api/orders/:orderId
          // (status === "paid" and exact amountPaise) before fulfilling any order.
          if (onSuccess) {
            onSuccess({ orderId: orderId });
          }
        }, delay);
        return;
      }

      if (payload.type === "expired" || payload.type === "failed") {
        terminalReached = true;
        if (onFailure) {
          onFailure({ orderId: orderId, reason: payload.type });
        }
      }
    }

    backdrop.addEventListener("click", function (event) {
      if (event.target === backdrop) {
        showConfirmPrompt();
      }
    });
    continueBtn.addEventListener("click", hideConfirmPrompt);
    confirmCloseBtn.addEventListener("click", function () {
      finalizeClose("closed");
    });

    window.addEventListener("message", onMessage);
    document.addEventListener("keydown", onKeyDown, true);
    activeOverlay = { cleanup: cleanup, orderId: orderId, gatewayOrigin: gatewayOrigin };
    dialog.focus();
  }

  if (typeof window !== "undefined") {
    window.JH10CPay = {
      open: openCheckout,
    };
  }
})();
