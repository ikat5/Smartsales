// The Android app (folder mobile/android/) shows these pages inside itself and does the check-in and the tracking on its own.
export const isPhoneApp = (ua: string) => /\bSalesgateApp\//.test(ua);

/** True inside the Android app: the page must then not send the position a second time, nor offer its own check-in. */
export const inPhoneApp = () => typeof navigator !== "undefined" && isPhoneApp(navigator.userAgent);

/** "rgb(14, 27, 51)" as "#0e1b33"; null when it is see-through or not a colour. */
export function hex(css: string): string | null {
  const m = /^rgba?\((\d+), ?(\d+), ?(\d+)(?:, ?([\d.]+))?\)$/.exec(css);
  return m && m[4] !== "0" ? `#${m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, "0")).join("")}` : null;
}

/** Tells the Android app the colours at the top and bottom of the page, now and whenever a page changes. Gives the function that stops it. */
export function followEdges(): () => void {
  const app = (window as { SalesgateApp?: { edges?: (top: string, bottom: string) => void } }).SalesgateApp;
  if (!app?.edges) return () => undefined;
  let last = "", frame = 0;
  const tell = () => {
    const paper = hex(getComputedStyle(document.body).backgroundColor), head = document.querySelector(".ap-head");
    const top = (head && hex(getComputedStyle(head).backgroundColor)) ?? paper;
    if (!top || !paper || last === (last = top + paper)) return;
    app.edges!(top, paper);
  };
  const soon = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(tell); };
  const watch = new MutationObserver(soon);
  watch.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "data-app"] });
  soon();
  return () => { watch.disconnect(); cancelAnimationFrame(frame); };
}
