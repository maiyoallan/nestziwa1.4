
import React, { useEffect, useState } from 'react';

const DEFAULTS = { green: '#15803D', sky: '#0284C7' };

function normalizeTheme(theme) {
  const legacy = {
    '#16804a': DEFAULTS.green,
    '#36a9dc': DEFAULTS.sky
  };

  const green = String(theme?.green || DEFAULTS.green).toLowerCase();
  const sky = String(theme?.sky || DEFAULTS.sky).toLowerCase();

  return {
    green: legacy[green] || green,
    sky: legacy[sky] || sky
  };
}

function applyTheme(theme) {
  document.documentElement.style.setProperty('--theme-green', theme.green);
  document.documentElement.style.setProperty('--theme-sky', theme.sky);
  document.documentElement.dataset.theme = 'school';
}

export default function ThemeSettings({ request }) {
  const [theme, setTheme] = useState(() => {
    try {
      return normalizeTheme(JSON.parse(localStorage.getItem('nz_theme') || '{}'));
    } catch {
      return DEFAULTS;
    }
  });

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [personalMode,setPersonalMode]=useState('school');
  const [personalBusy,setPersonalBusy]=useState(false);

  useEffect(() => {
    applyTheme(theme);
    localStorage.setItem('nz_theme', JSON.stringify(theme));
  }, [theme]);

  useEffect(() => {
    let active = true;
    request('/assets/theme')
      .then(value => {
        if (active && value?.green && value?.sky) setTheme(normalizeTheme(value));
      })
      .catch(error => {
        if (active) setMessage(error.message);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active=true;
    request('/assets/personal-theme').then(value=>{
      if(active&&value?.mode){
        setPersonalMode(value.mode);
        if(value.mode==='dark')document.documentElement.dataset.theme='dark';
        if(value.mode==='light')document.documentElement.dataset.theme='light';
        if(value.mode==='system')document.documentElement.dataset.theme='system';
      }
    }).catch(()=>{});
    return()=>{active=false;};
  },[request]);

  async function save() {
    setBusy(true);
    setMessage('');

    try {
      await request('/assets/theme', {
        method: 'PUT',
        body: JSON.stringify(theme)
      });
      setMessage('School colours saved for all users.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function savePersonal(mode) {
    setPersonalBusy(true);
    setMessage('');
    try {
      await request('/assets/personal-theme',{
        method:'PUT',
        body:JSON.stringify({mode,colors:mode==='custom'?{green:theme.green,sky:theme.sky,primary:theme.green,secondary:theme.sky,accent:theme.sky,background:'#F7F6FA'}:null})
      });
      setPersonalMode(mode);
      document.documentElement.dataset.theme=mode;
      setMessage('Personal appearance saved. Your preference will remain after sign-in.');
    } catch(error) {
      setMessage(error.message);
    } finally {
      setPersonalBusy(false);
    }
  }

  return (
    <section className="theme-settings-card">
      <div>
        <div className="eyebrow">PERSONAL APPEARANCE</div>
        <h2>Your theme</h2>
        <p>Choose a preference for this account only.</p>
        <div className="theme-swatches">
          {['light','dark','system','school','custom'].map(mode=>(
            <button type="button" key={mode} className={personalMode===mode?'primary-btn':'secondary-btn'} disabled={personalBusy} onClick={()=>savePersonal(mode)}>
              {mode==='system'?'System default':mode[0].toUpperCase()+mode.slice(1)}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="eyebrow">SCHOOL BRANDING</div>
        <h2>Website colours</h2>
        <p>
          Choose green and sky blue for the school website.
          Saved colours apply to every staff and student account.
        </p>
        {message && (
          <small className="theme-save-message">{message}</small>
        )}
      </div>

      <div className="theme-swatches">
        <label>
          <span>Green</span>
          <input
            aria-label="Choose theme green"
            type="color"
            value={theme.green}
            onChange={event =>
              setTheme(current => ({
                ...current,
                green: event.target.value
              }))
            }
          />
        </label>

        <label>
          <span>Sky blue</span>
          <input
            aria-label="Choose theme sky blue"
            type="color"
            value={theme.sky}
            onChange={event =>
              setTheme(current => ({
                ...current,
                sky: event.target.value
              }))
            }
          />
        </label>

        <button
          className="secondary-btn"
          onClick={() => setTheme(DEFAULTS)}
        >
          Reset school colours
        </button>

        <button
          className="primary-btn"
          disabled={busy}
          onClick={save}
        >
          {busy ? 'Saving...' : 'Save school colours'}
        </button>
      </div>
    </section>
  );
}
