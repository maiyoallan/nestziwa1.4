export const INSTALL_DISMISS_KEY = 'nz_pwa_install_dismissed_until';
export const INSTALL_DISMISS_MS = 30 * 24 * 60 * 60 * 1000;

export function isIOSDevice(navigatorLike = {}) {
  const userAgent = navigatorLike.userAgent || '';
  return /iPhone|iPad|iPod/i.test(userAgent)
    || (navigatorLike.platform === 'MacIntel' && (navigatorLike.maxTouchPoints || 0) > 1);
}

export function getInstallInstructions(navigatorLike = {}) {
  if (!isIOSDevice(navigatorLike)) return null;
  return [
    'Open this page in Safari.',
    'Tap the Share button.',
    'Choose Add to Home Screen, then tap Add.',
  ];
}

export function isStandalone(windowLike = globalThis.window) {
  if (!windowLike) return false;
  const appleStandalone = windowLike.navigator?.standalone === true;
  try {
    return appleStandalone || Boolean(windowLike.matchMedia?.('(display-mode: standalone)').matches);
  } catch {
    return appleStandalone;
  }
}

function readDismissal(storage, now) {
  try {
    const until = Number(storage?.getItem(INSTALL_DISMISS_KEY) || 0);
    return Number.isFinite(until) && until > now ? until : 0;
  } catch {
    return 0;
  }
}

export function createPwaInstallManager(windowLike, storage, now = () => Date.now()) {
  if (storage === undefined) {
    try { storage = windowLike?.localStorage; } catch { storage = null; }
  }
  const listeners = new Set();
  let deferredPrompt = null;
  let dismissalUntil = readDismissal(storage, now());
  let installed = isStandalone(windowLike);
  let installOutcome = '';
  let mediaQuery;

  const userAgent = windowLike?.navigator?.userAgent || '';
  const ios = isIOSDevice(windowLike?.navigator);
  const knownNativeBrowser = /Android|Chrome|CriOS|Edg|OPR|SamsungBrowser/i.test(userAgent);

  function snapshot() {
    return {
      installed,
      ios,
      canPrompt: Boolean(deferredPrompt) && !installed,
      supported: ios || knownNativeBrowser || Boolean(deferredPrompt),
      dismissalUntil,
      dismissed: dismissalUntil > now(),
      installOutcome,
    };
  }

  function emit() {
    const value = snapshot();
    listeners.forEach(listener => listener(value));
  }

  function onBeforeInstallPrompt(event) {
    event.preventDefault();
    if (!installed) {
      deferredPrompt = event;
      installOutcome = '';
      emit();
    }
  }

  function onAppInstalled() {
    deferredPrompt = null;
    installed = true;
    installOutcome = 'installed';
    emit();
  }

  function onDisplayModeChange(event) {
    installed = Boolean(event.matches) || windowLike?.navigator?.standalone === true;
    if (installed) deferredPrompt = null;
    emit();
  }

  function start() {
    if (!windowLike?.addEventListener) return () => {};
    windowLike.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    windowLike.addEventListener('appinstalled', onAppInstalled);
    try {
      mediaQuery = windowLike.matchMedia?.('(display-mode: standalone)');
      if (mediaQuery?.addEventListener) mediaQuery.addEventListener('change', onDisplayModeChange);
      else mediaQuery?.addListener?.(onDisplayModeChange);
    } catch {
      mediaQuery = null;
    }
    return () => {
      windowLike.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      windowLike.removeEventListener('appinstalled', onAppInstalled);
      if (mediaQuery?.removeEventListener) mediaQuery.removeEventListener('change', onDisplayModeChange);
      else mediaQuery?.removeListener?.(onDisplayModeChange);
    };
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  async function promptInstall() {
    if (!deferredPrompt || installed) return { outcome: 'unavailable' };
    const promptEvent = deferredPrompt;
    deferredPrompt = null;
    installOutcome = '';
    emit();
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      installOutcome = choice?.outcome === 'accepted' ? 'accepted' : 'dismissed';
      emit();
      return { outcome: installOutcome };
    } catch (error) {
      installOutcome = 'error';
      emit();
      return { outcome: 'error', error };
    }
  }

  function dismiss() {
    dismissalUntil = now() + INSTALL_DISMISS_MS;
    try {
      storage?.setItem(INSTALL_DISMISS_KEY, String(dismissalUntil));
    } catch {
      // Dismissal still applies for this page session when storage is unavailable.
    }
    emit();
  }

  return { start, subscribe, snapshot, promptInstall, dismiss };
}
