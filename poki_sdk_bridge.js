/**
 * Poki SDK v2 Bridge
 * Integrates: PokiSDK.init(), gameLoadingFinished(), gameplayStart/Stop,
 * commercialBreak(), rewardedBreak(), and Incognito-safe storage.
 */
(function (window) {
  'use strict';

  var sdkReady = false;
  var gameplayActive = false;
  var adInFlight = false;
  var pauseHandlers = [];
  var resumeHandlers = [];

  var mem = {};
  window.safeStorage = {
    getItem: function (k) {
      try {
        if (window.localStorage && typeof window.localStorage.getItem === 'function') {
          var v = window.localStorage.getItem(k);
          if (v !== null && typeof v !== 'undefined') return v;
        }
      } catch (e) {}
      return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null;
    },
    setItem: function (k, v) {
      var s = String(v);
      mem[k] = s;
      try {
        if (window.localStorage && typeof window.localStorage.setItem === 'function') {
          window.localStorage.setItem(k, s);
        }
      } catch (e) {}
    },
    removeItem: function (k) {
      delete mem[k];
      try {
        if (window.localStorage && typeof window.localStorage.removeItem === 'function') {
          window.localStorage.removeItem(k);
        }
      } catch (e) {}
    },
    clear: function () {
      mem = {};
      try {
        if (window.localStorage && typeof window.localStorage.clear === 'function') {
          window.localStorage.clear();
        }
      } catch (e) {}
    }
  };

  try {
    if (!window.localStorage) {
      Object.defineProperty(window, 'localStorage', {
        get: function () { return window.safeStorage; },
        configurable: true
      });
    }
  } catch (e) {
    try { window.localStorage = window.safeStorage; } catch (err) {}
  }

  function hasSdk() {
    return typeof window.PokiSDK !== 'undefined';
  }

  function notifyPause() {
    for (var i = 0; i < pauseHandlers.length; i++) {
      try { pauseHandlers[i](); } catch (e) {}
    }
  }

  function notifyResume() {
    for (var i = 0; i < resumeHandlers.length; i++) {
      try { resumeHandlers[i](); } catch (e) {}
    }
  }

  window.PokiBridge = {
    init: function () {
      if (!hasSdk() || typeof window.PokiSDK.init !== 'function') {
        return Promise.resolve(false);
      }
      return window.PokiSDK.init().then(function () {
        sdkReady = true;
        return true;
      }).catch(function () {
        sdkReady = false;
        return false;
      });
    },

    gameLoadingFinished: function () {
      try {
        if (hasSdk() && typeof window.PokiSDK.gameLoadingFinished === 'function') {
          window.PokiSDK.gameLoadingFinished();
        }
      } catch (e) {}
    },

    gameplayStart: function () {
      if (gameplayActive) return;
      gameplayActive = true;
      try {
        if (hasSdk() && typeof window.PokiSDK.gameplayStart === 'function') {
          window.PokiSDK.gameplayStart();
        }
      } catch (e) {}
    },

    gameplayStop: function () {
      if (!gameplayActive) return;
      gameplayActive = false;
      try {
        if (hasSdk() && typeof window.PokiSDK.gameplayStop === 'function') {
          window.PokiSDK.gameplayStop();
        }
      } catch (e) {}
    },

    onPause: function (cb) {
      if (typeof cb === 'function') pauseHandlers.push(cb);
    },

    onResume: function (cb) {
      if (typeof cb === 'function') resumeHandlers.push(cb);
    },

    commercialBreak: function () {
      if (adInFlight) return Promise.resolve();
      if (!hasSdk() || typeof window.PokiSDK.commercialBreak !== 'function') {
        return Promise.resolve();
      }
      adInFlight = true;
      var wasActive = gameplayActive;
      if (gameplayActive) window.PokiBridge.gameplayStop();
      notifyPause();
      return window.PokiSDK.commercialBreak().then(function () {
        adInFlight = false;
        notifyResume();
        if (wasActive) window.PokiBridge.gameplayStart();
      }).catch(function () {
        adInFlight = false;
        notifyResume();
        if (wasActive) window.PokiBridge.gameplayStart();
      });
    },

    rewardedBreak: function () {
      if (adInFlight) return Promise.resolve(false);
      if (!hasSdk() || typeof window.PokiSDK.rewardedBreak !== 'function') {
        var isLocal = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
        return Promise.resolve(isLocal);
      }
      adInFlight = true;
      var wasActive = gameplayActive;
      if (gameplayActive) window.PokiBridge.gameplayStop();
      notifyPause();
      return window.PokiSDK.rewardedBreak().then(function (withReward) {
        adInFlight = false;
        notifyResume();
        if (wasActive) window.PokiBridge.gameplayStart();
        return !!withReward;
      }).catch(function () {
        adInFlight = false;
        notifyResume();
        if (wasActive) window.PokiBridge.gameplayStart();
        return false;
      });
    }
  };
})(window);
