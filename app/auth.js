'use strict';
window.encoreSession = (async () => {
  const response = await fetch('/api/auth-config');
  if (!response.ok) throw Error('Account settings could not be loaded.');
  const config = await response.json();
  if (config.mode !== 'firebase') {
    const entry = document.querySelector('.account-entry');
    if (entry && config.signupUrl) {
      entry.href = config.signupUrl;
      entry.textContent = 'Sign up';
    }
    return {config};
  }
  const [app, sdk] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js')
  ]);
  const auth = sdk.getAuth(app.initializeApp(config.firebase));
  if (config.emulator) sdk.connectAuthEmulator(auth, 'http://' + config.emulator);
  await auth.authStateReady();
  const shortcuts = document.querySelector('body.marketplace #shortcuts');
  const updateShortcuts = user => {
    if (shortcuts) shortcuts.dataset.signedIn = String(Boolean(user));
  };
  updateShortcuts(auth.currentUser);
  const initialUid = auth.currentUser?.uid;
  if (location.pathname !== '/account.html') {
    sdk.onAuthStateChanged(auth, user => {
      updateShortcuts(user);
      if (user?.uid !== initialUid) location.reload();
    });
  }
  return {config, auth, sdk};
})();
window.aidexFetch = async (path, options = {}) => {
  const {auth, config} = await window.encoreSession;
  if (!auth) return fetch(path, options);
  const user = auth.currentUser;
  function goToAccount() {
    location.replace('/account.html?' + new URLSearchParams({mode:'signin',next:location.pathname + location.search + location.hash}));
  }
  if (!user || (!config.emulator && (!user.emailVerified || !user.phoneNumber))) {
    goToAccount();
    throw Error('Verify your account to continue.');
  }
  const headers = new Headers(options.headers);
  headers.set('Authorization', 'Bearer ' + await user.getIdToken());
  const response = await fetch(path, {...options, headers});
  if (response.status === 401) {
    await auth.signOut();
    goToAccount();
  }
  return response;
};
