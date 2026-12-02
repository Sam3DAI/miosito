/* Click IDs remain in browser storage under the existing Marketing preference. */
(function (window) {
  'use strict';

  const CLICK_ID_NAMES = ['gclid', 'gbraid', 'wbraid'];
  const MARKETING_PREFERENCES = 'cookieconsent_prefs';
  const CHANGE_EVENT = 'solvex:ad-attribution-changed';
  const params = new URLSearchParams(window.location.search);
  const fromUrl = Object.fromEntries(CLICK_ID_NAMES.map((name) => [name, params.get(name) || '']));

  function readOfflineClickId() {
    if (window.__adsConsentGranted !== true) return '';

    try {
      const preferences = JSON.parse(window.localStorage.getItem(MARKETING_PREFERENCES) || 'null');
      const version = window.SolveXConsent50?.version;
      if (!version || preferences?.version !== version || preferences.ads !== true
        || typeof preferences.analytics !== 'boolean' || Object.keys(preferences).length !== 3) return '';
      const gclid = window.sessionStorage.getItem('gclid') || '';
      // This checks the shape only. Google validates the click at import.
      return /^[A-Za-z0-9_-]{1,256}$/.test(gclid) ? gclid : '';
    } catch (_) {
      return '';
    }
  }

  function clearClickIds() {
    try {
      CLICK_ID_NAMES.forEach((name) => {
        window.sessionStorage.removeItem(name);
        window.localStorage.removeItem(name);
      });
    } catch (_) {}

    window.dispatchEvent(new Event(CHANGE_EVENT));
  }

  function persistClickIds() {
    if (!window.__adsConsentGranted) {
      clearClickIds();
      return;
    }

    CLICK_ID_NAMES.forEach((name) => {
      try {
        if (fromUrl[name]) window.sessionStorage.setItem(name, fromUrl[name]);
      } catch (_) { /* Storage restrictions must not affect forms. */ }
    });
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }

  window.__persistAdParams = persistClickIds;
  window.__clearAdParams = clearClickIds;
  window.__readOfflineAdClick = readOfflineClickId;
})(window);
