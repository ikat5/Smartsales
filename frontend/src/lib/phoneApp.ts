// The Android app (folder mobile/android/) shows these pages inside itself and does the check-in and the tracking on its own.
export const isPhoneApp = (ua: string) => /\bSalesgateApp\//.test(ua);

/** True inside the Android app: the page must then not send the position a second time, nor offer its own check-in. */
export const inPhoneApp = () => typeof navigator !== "undefined" && isPhoneApp(navigator.userAgent);
