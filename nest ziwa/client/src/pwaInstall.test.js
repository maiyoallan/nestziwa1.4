import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPwaInstallManager,
  getInstallInstructions,
  INSTALL_DISMISS_KEY,
  INSTALL_DISMISS_MS,
  isStandalone,
} from './pwaInstall.js';

function makeBrowser({ userAgent = 'Mozilla/5.0 (X11; Linux x86_64) Firefox/130.0', standalone = false, now = 1_000 } = {}) {
  const listeners = new Map();
  const values = new Map();
  const mediaListeners = new Set();
  const mediaQuery = {
    matches: standalone,
    addEventListener: (type, listener) => type === 'change' && mediaListeners.add(listener),
    removeEventListener: (type, listener) => type === 'change' && mediaListeners.delete(listener),
  };
  const windowLike = {
    navigator: { userAgent, platform: 'Linux x86_64', maxTouchPoints: 0 },
    addEventListener(type, listener) { listeners.set(type, [...(listeners.get(type) || []), listener]); },
    removeEventListener(type, listener) { listeners.set(type, (listeners.get(type) || []).filter(item => item !== listener)); },
    matchMedia: () => mediaQuery,
  };
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
  return {
    windowLike,
    storage,
    listeners,
    mediaListeners,
    now: () => now,
    dispatch(type, event = {}) { (listeners.get(type) || []).forEach(listener => listener(event)); },
    changeStandalone(matches) { mediaQuery.matches = matches; mediaListeners.forEach(listener => listener({ matches })); },
  };
}

test('defers beforeinstallprompt and only invokes it from promptInstall', async () => {
  const browser = makeBrowser({ userAgent: 'Mozilla/5.0 Chrome/130.0.0.0' });
  const manager = createPwaInstallManager(browser.windowLike, browser.storage, browser.now);
  manager.start();
  let prompts = 0;
  let prevented = false;
  browser.dispatch('beforeinstallprompt', {
    preventDefault() { prevented = true; },
    async prompt() { prompts += 1; },
    userChoice: Promise.resolve({ outcome: 'accepted' }),
  });
  assert.equal(prevented, true);
  assert.equal(manager.snapshot().canPrompt, true);
  assert.equal(prompts, 0);
  assert.deepEqual(await manager.promptInstall(), { outcome: 'accepted' });
  assert.equal(prompts, 1);
  assert.equal(manager.snapshot().installed, false, 'an accepted prompt is not itself proof of installation');
  assert.equal(manager.snapshot().installOutcome, 'accepted');
});

test('records dismissed native prompt without claiming installation', async () => {
  const browser = makeBrowser({ userAgent: 'Mozilla/5.0 Chrome/130.0.0.0' });
  const manager = createPwaInstallManager(browser.windowLike, browser.storage, browser.now);
  manager.start();
  browser.dispatch('beforeinstallprompt', { preventDefault() {}, prompt() {}, userChoice: Promise.resolve({ outcome: 'dismissed' }) });
  assert.deepEqual(await manager.promptInstall(), { outcome: 'dismissed' });
  assert.equal(manager.snapshot().installed, false);
  assert.equal(manager.snapshot().installOutcome, 'dismissed');
});

test('persists Not now dismissal for thirty days', () => {
  const browser = makeBrowser({ now: 10_000 });
  const manager = createPwaInstallManager(browser.windowLike, browser.storage, browser.now);
  manager.dismiss();
  assert.equal(browser.storage.getItem(INSTALL_DISMISS_KEY), String(10_000 + INSTALL_DISMISS_MS));
  assert.equal(manager.snapshot().dismissed, true);
});

test('tracks appinstalled and standalone display-mode changes', () => {
  const browser = makeBrowser({ userAgent: 'Mozilla/5.0 Chrome/130.0.0.0' });
  const manager = createPwaInstallManager(browser.windowLike, browser.storage, browser.now);
  manager.start();
  browser.dispatch('appinstalled');
  assert.equal(manager.snapshot().installed, true);
  assert.equal(manager.snapshot().installOutcome, 'installed');

  const secondBrowser = makeBrowser({ userAgent: 'Mozilla/5.0 Chrome/130.0.0.0' });
  const secondManager = createPwaInstallManager(secondBrowser.windowLike, secondBrowser.storage, secondBrowser.now);
  secondManager.start();
  secondBrowser.changeStandalone(true);
  assert.equal(secondManager.snapshot().installed, true);
  assert.equal(isStandalone({ navigator: { standalone: true } }), true);
});

test('reports unsupported browsers without inventing a native prompt', async () => {
  const browser = makeBrowser();
  const manager = createPwaInstallManager(browser.windowLike, browser.storage, browser.now);
  assert.equal(manager.snapshot().supported, false);
  assert.equal(manager.snapshot().canPrompt, false);
  assert.deepEqual(await manager.promptInstall(), { outcome: 'unavailable' });
});

test('provides iPhone and iPad Add to Home Screen instructions', () => {
  assert.deepEqual(getInstallInstructions({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }), [
    'Open this page in Safari.',
    'Tap the Share button.',
    'Choose Add to Home Screen, then tap Add.',
  ]);
  assert.deepEqual(getInstallInstructions({ platform: 'MacIntel', maxTouchPoints: 5 }), [
    'Open this page in Safari.',
    'Tap the Share button.',
    'Choose Add to Home Screen, then tap Add.',
  ]);
  assert.equal(getInstallInstructions({ userAgent: 'Mozilla/5.0 Windows NT 10.0' }), null);
});
