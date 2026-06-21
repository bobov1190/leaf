/**
 * onboarding.js — Leaf first-run wizard
 * Shows a 4-step onboarding guide to users who haven't seen it yet.
 * Stored in localStorage under the key 'folio_onboarded'.
 */

(function () {
  'use strict';

  const STORAGE_KEY = 'leaf_onboarded';
  const TOTAL_STEPS = 4;
  let currentStep = 0;

  function isOnboarded() {
    try { return !!localStorage.getItem(STORAGE_KEY); } catch { return false; }
  }

  function markOnboarded() {
    try { localStorage.setItem(STORAGE_KEY, '1'); } catch {}
  }

  function showOnboarding() {
    const modal = document.getElementById('onboardingModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    goToStep(0);
  }

  function hideOnboarding() {
    const modal = document.getElementById('onboardingModal');
    if (modal) modal.classList.add('hidden');
    markOnboarded();
  }

  function goToStep(step) {
    currentStep = step;

    // Update step panels
    for (let i = 0; i < TOTAL_STEPS; i++) {
      const el = document.getElementById('ob-step-' + i);
      if (el) el.classList.toggle('active', i === step);
    }

    // Update progress dots
    document.querySelectorAll('.ob-dot').forEach((dot, i) => {
      dot.classList.toggle('active', i <= step);
    });

    // Update nav buttons
    const backBtn = document.getElementById('obBackBtn');
    const nextBtn = document.getElementById('obNextBtn');
    const skipBtn = document.getElementById('obSkipBtn');

    if (backBtn) backBtn.style.display = step > 0 ? 'inline-flex' : 'none';
    if (skipBtn) skipBtn.style.display = step < TOTAL_STEPS - 1 ? 'inline-flex' : 'none';

    if (nextBtn) {
      if (step === TOTAL_STEPS - 1) {
        nextBtn.textContent = 'Get started 🚀';
        nextBtn.style.minWidth = '160px';
      } else {
        nextBtn.textContent = 'Next →';
        nextBtn.style.minWidth = '';
      }
    }
  }

  function bindEvents() {
    const nextBtn = document.getElementById('obNextBtn');
    const backBtn = document.getElementById('obBackBtn');
    const skipBtn = document.getElementById('obSkipBtn');

    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        if (currentStep < TOTAL_STEPS - 1) {
          goToStep(currentStep + 1);
        } else {
          hideOnboarding();
        }
      });
    }

    if (backBtn) {
      backBtn.addEventListener('click', function () {
        if (currentStep > 0) goToStep(currentStep - 1);
      });
    }

    if (skipBtn) {
      skipBtn.addEventListener('click', hideOnboarding);
    }
  }

  /**
   * Wait for Firebase auth to resolve, then check if this is a new user.
   * We hook into the existing auth module via onAuthStateChanged.
   * If user is new (no 'folio_onboarded' flag), show onboarding.
   */
  function init() {
    bindEvents();

    // Wait for auth to be available (firebase-config.js defines window.auth)
    function waitForAuth(attempts) {
      if (window.auth && window.auth.onAuthStateChanged) {
        window.auth.onAuthStateChanged(function (user) {
          if (user && !isOnboarded()) {
            // Small delay so the main app UI can settle first
            setTimeout(showOnboarding, 800);
          }
        });
      } else if (attempts > 0) {
        setTimeout(function () { waitForAuth(attempts - 1); }, 300);
      }
    }

    waitForAuth(20);
  }

  // Boot when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
