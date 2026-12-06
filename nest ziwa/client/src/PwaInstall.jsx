import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { createPwaInstallManager, getInstallInstructions } from './pwaInstall.js';

const PwaInstallContext = createContext(null);

export function usePwaInstall() {
  return useContext(PwaInstallContext) || { openInstaller() {}, state: { installed: false } };
}

export function PwaInstallButton({ className = 'pwa-install-entry' }) {
  const { openInstaller, state } = usePwaInstall();
  if (state.installed) return null;
  return <button type="button" className={className} onClick={openInstaller}>
    <Download size={17} aria-hidden="true"/><span>Install App</span>
  </button>;
}

export function PwaInstallProvider({ children }) {
  const managerRef = useRef(null);
  if (!managerRef.current && typeof window !== 'undefined') {
    managerRef.current = createPwaInstallManager(window);
  }
  const manager = managerRef.current;
  const [state, setState] = useState(() => manager?.snapshot() || { installed: false, ios: false, canPrompt: false, supported: false, dismissed: false, installOutcome: '' });
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    if (!manager) return undefined;
    const unsubscribe = manager.subscribe(setState);
    const stop = manager.start();
    setState(manager.snapshot());
    return () => { unsubscribe(); stop(); };
  }, [manager]);

  useEffect(() => {
    if (state.installed || state.dismissed || (!state.canPrompt && !state.ios)) return undefined;
    const timer = window.setTimeout(() => setOpen(true), 25000);
    return () => window.clearTimeout(timer);
  }, [state.installed, state.dismissed, state.canPrompt, state.ios]);

  function dismiss() {
    manager?.dismiss();
    setOpen(false);
    setFeedback('');
  }

  async function install() {
    if (!manager || !state.canPrompt) return;
    const result = await manager.promptInstall();
    if (result.outcome === 'accepted') setFeedback('The browser accepted the installation request. Follow any remaining browser steps; the app will show as installed once your device confirms it.');
    else if (result.outcome === 'dismissed') setFeedback('The browser install prompt was dismissed. You can try again from your browser menu.');
    else setFeedback('The install prompt is unavailable right now. Use your browser menu to install or add this app to your home screen.');
  }

  const context = { openInstaller: () => { setFeedback(''); setOpen(true); }, state };
  return <PwaInstallContext.Provider value={context}>
    {children}
    <InstallDialog open={open && !state.installed} state={state} feedback={feedback} onDismiss={dismiss} onInstall={install}/>
  </PwaInstallContext.Provider>;
}

function InstallDialog({ open, state, feedback, onDismiss, onInstall }) {
  const dialogRef = useRef(null);
  const iosInstructions = state.ios ? getInstallInstructions(window.navigator) : null;
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return <dialog ref={dialogRef} className="pwa-install-dialog" aria-labelledby="pwa-install-title" onCancel={event => { event.preventDefault(); onDismiss(); }}>
    <div className="pwa-install-card">
      <button type="button" className="pwa-install-close" aria-label="Close install information" onClick={onDismiss}><X size={19}/></button>
      <img src="/icon-192.png" alt="" className="pwa-install-icon"/>
      <div className="eyebrow">NEST ZIWA APP INSTALLER</div>
      <h2 id="pwa-install-title">Take Nest Ziwa with you</h2>
      <p className="pwa-install-intro">Add the school workspace to your home screen for a focused, app-like experience.</p>

      {iosInstructions ? <div className="pwa-install-instructions">
        <b>Install on iPhone or iPad</b>
        <ol>{iosInstructions.map((instruction, index) => <li key={instruction}>{index === 2 ? <>Choose <strong>Add to Home Screen</strong>, then tap Add.</> : instruction}</li>)}</ol>
      </div> : state.canPrompt ? <button type="button" className="primary-btn pwa-install-action" onClick={onInstall}><Download size={17}/> Install Nest Ziwa</button>
        : state.supported ? <div className="pwa-install-note">Open your browser menu and choose <b>Install app</b> or <b>Add to Home screen</b>. The browser may take a moment to make its install option available.</div>
          : <div className="pwa-install-note">App installation isn’t available in this browser. Open Nest Ziwa in Chrome on Android or a supported desktop browser to install it.</div>}

      {feedback && <p className="pwa-install-feedback" role="status">{feedback}</p>}
      <button type="button" className="pwa-install-later" onClick={onDismiss}>Not now</button>
    </div>
  </dialog>;
}
