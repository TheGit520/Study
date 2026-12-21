// js/install.js
let deferredPrompt = null;
let button = null;

export function setupInstallButton() {
  if (button) return;

  // Floating button — hidden until the browser says the app is installable
  button = document.createElement('button');
  button.id = 'install-app-btn';
  button.className = 'install-btn';
  button.type = 'button';
  button.textContent = 'نصب برنامه';
  button.hidden = true;
  document.body.appendChild(button);

  // Chrome fires this when the site passes installability checks
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();               // don’t show the browser’s own UI
    deferredPrompt = e;
    button.hidden = false;
  });

  button.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    button.disabled = true;

    deferredPrompt.prompt();          // show Chrome’s install dialog
    const { outcome } = await deferredPrompt.userChoice;

    // A prompt object can only be used once
    deferredPrompt = null;
    button.disabled = false;

    if (outcome === 'accepted') {
      button.hidden = true;           // user installed it
    }
  });

  // Hide the button if installed through any path
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    button.hidden = true;
  });
}
