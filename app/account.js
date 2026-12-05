'use strict';
(async () => {
  const el = id => document.getElementById(id);
  const status = el('status');
  const params = new URLSearchParams(location.search);
  const vendor = params.get('role') === 'vendor' || params.get('next')?.startsWith('/business.html');
  const next = new URL(params.get('next') || (vendor ? '/business.html' : '/'), location.origin);
  el(vendor ? 'vendor-account' : 'customer-account').setAttribute('aria-current','page');
  if (vendor) el('continue').textContent = 'Open my dashboard';
  const destination = next.origin === location.origin && ['/', '/index.html', '/business.html'].includes(next.pathname) ? next.href : '/';
  el('continue').href = destination;
  let creating = true, confirmation, verifier, busy = false;
  const {config, auth, sdk} = await window.encoreSession;
  if (!auth) {
    el('description').textContent = config.mode === 'gateway' ? 'Your account is managed by the booking gateway.' : 'You’re browsing the guest demo. Firebase signup is available in the account-enabled storefront.';
    if (config.signupUrl) {
      el('continue').href = config.signupUrl + (vendor ? '?role=vendor' : '');
      el('continue').textContent = 'Open account-enabled storefront';
    }
    el('continue').hidden = false;
    return;
  }
  if (config.emulator) {
    const inbox = 'http://' + config.emulator + '/emulator/v1/projects/' + config.firebase.projectId;
    el('demo-email').hidden = false;
    el('demo-code').hidden = false;
    handle('demo-email','click',async () => {
      const {oobCodes} = await (await fetch(inbox + '/oobCodes')).json();
      const email = oobCodes.reverse().find(item => item.email === auth.currentUser.email && item.requestType === 'VERIFY_EMAIL');
      if (!email) {status.textContent = 'Request a new verification email first.'; return;}
      await sdk.applyActionCode(auth,email.oobCode);
      await sdk.reload(auth.currentUser);
    });
    handle('demo-code','click',async () => {
      const {verificationCodes} = await (await fetch(inbox + '/verificationCodes')).json();
      const sms = verificationCodes.reverse().find(item => item.phoneNumber === el('phone-step').elements.phone.value.trim());
      status.textContent = sms ? 'Local verification code: ' + sms.code : 'Request a new code first.';
    });
  }
  const credentialForm = el('credentials');
  const password = credentialForm.elements.password;
  let workspace, lookupUid, lookupError = false;
  async function checkWorkspace(user) {
    lookupUid = user.uid;
    lookupError = false;
    try {
      const response = await window.aidexFetch('/api/workspace');
      if (!response.ok) throw Error();
      const result = await response.json();
      if (auth.currentUser?.uid === user.uid) workspace = result.vendor;
    } catch {
      if (auth.currentUser?.uid === user.uid) lookupError = true;
    }
    render();
  }
  function render() {
    const user = auth.currentUser;
    for (const id of ['credentials','email-step','phone-step','code-step','vendor-step','workspace-retry','continue']) el(id).hidden = true;
    el('signout').hidden = !user;
    const step = !user ? 'credentials' : !user.emailVerified ? 'email-step' : !user.phoneNumber ? (confirmation ? 'code-step' : 'phone-step') : 'continue';
    if (vendor && step === 'continue' && !workspace) {
      if (lookupUid !== user.uid) checkWorkspace(user);
      if (workspace === null) {
        el('title').textContent = 'Connect your business';
        el('description').textContent = 'Enter the invitation issued to ' + user.email + ' for your listed business.';
        el('vendor-step').hidden = false;
        el('demo-workspace').hidden = !config.emulator;
      } else {
        el('title').textContent = 'Your workspace';
        el('description').textContent = lookupError ? 'Your workspace could not be loaded.' : 'Checking your business access…';
        el('workspace-retry').hidden = !lookupError;
      }
      return;
    }
    el(step).hidden = false;
    el('title').textContent = {
      credentials:creating ? (vendor ? 'Create your vendor account' : 'Create your customer account') : 'Welcome back',
      'email-step':'Check your email', 'phone-step':'Verify your mobile number',
      'code-step':'Enter your code', continue:'Your account is ready'
    }[step];
    el('description').textContent = {
      credentials:vendor ? 'Sign in or register to manage your assistant, enquiries and seats.' : creating ? 'Save your trips, vendor conversations and operator replies in one place.' : 'Sign in to pick up your conversations.',
      'email-step':'Open the verification link for ' + (user?.email || '') + ', then return here.',
      'phone-step':'Link your mobile number to this account. You can choose WhatsApp updates for individual enquiries.',
      'code-step':config.emulator ? 'Use the six-digit code from the local Firebase emulator.' : 'Enter the verification code sent to your mobile.',
      continue:'Signed in as ' + (user?.email || '') + '. Your email and mobile number are verified.'
    }[step];
    if (config.emulator && step === 'phone-step') el('sms-info').textContent = 'Local demo. Use a fictional number. The emulator generates the code without sending an SMS.';
    el('toggle').textContent = creating ? 'Already registered? Sign in' : 'New here? Create an account';
    el('submit-email').textContent = creating ? 'Create account' : 'Sign in';
    el('reset-password').hidden = creating;
    password.autocomplete = creating ? 'new-password' : 'current-password';
  }
  function handle(id, event, work) {
    el(id).addEventListener(event, async e => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      const button = e.submitter || e.currentTarget;
      button.disabled = true;
      status.textContent = '';
      try { await work(); }
      catch (err) {
        const messages = {'auth/invalid-credential':'Check your email and password and try again.', 'auth/email-already-in-use':'This email already has an account. Sign in to continue.', 'auth/credential-already-in-use':'That number is already linked to another account.', 'auth/invalid-verification-code':'That code did not match. Try again.', 'auth/code-expired':'This code has expired. Request another code.', 'auth/too-many-requests':'Too many attempts. Please try again later.', 'auth/weak-password':'Choose a stronger password of at least six characters.'};
        status.textContent = messages[err.code] || ('Could not complete this step. Please retry.' + (err.code ? ' (' + err.code + ')' : ''));
      } finally { busy = false; button.disabled = false; render(); }
    });
  }
  handle('toggle','click',() => { creating = !creating; password.value = ''; });
  handle('credentials','submit',async () => {
    const email = credentialForm.elements.email.value.trim();
    if (creating) {
      const {user} = await sdk.createUserWithEmailAndPassword(auth,email,password.value);
      await sdk.sendEmailVerification(user);
    } else {
      await sdk.signInWithEmailAndPassword(auth,email,password.value);
    }
    password.value = '';
  });
  handle('reset-password','click',async () => {
    if (!credentialForm.elements.email.reportValidity()) return;
    await sdk.sendPasswordResetEmail(auth,credentialForm.elements.email.value.trim());
    status.textContent = 'If an account matches, check its email for a reset link.';
  });
  handle('resend','click',async () => {
    await sdk.sendEmailVerification(auth.currentUser);
    status.textContent = 'Verification email requested.';
  });
  handle('email-done','click',async () => {
    await sdk.reload(auth.currentUser);
    if (!auth.currentUser.emailVerified) status.textContent = 'Verification is still pending. Open the email link first.';
  });
  handle('phone-step','submit',async () => {
    verifier?.clear();
    verifier = new sdk.RecaptchaVerifier(auth,'captcha',{size:'invisible'});
    try { confirmation = await sdk.linkWithPhoneNumber(auth.currentUser,el('phone-step').elements.phone.value.trim(),verifier); }
    finally { verifier.clear(); verifier = null; }
  });
  handle('code-step','submit',async () => {
    await confirmation.confirm(el('code-step').elements.code.value.trim());
    await sdk.reload(auth.currentUser);
    await auth.currentUser.getIdToken(true);
    el('code-step').reset();
    confirmation = null;
  });
  handle('change-phone','click',() => { confirmation = null; el('code-step').reset(); });
  async function activate(demo) {
    const response = await window.aidexFetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'activate-workspace',invite:el('vendor-step').elements.invite.value.trim(),demo})});
    const result = await response.json();
    if (!response.ok) {status.textContent = result.error || 'Could not activate this workspace.';return;}
    workspace = result.vendor;
    el('vendor-step').reset();
  }
  handle('workspace-retry','click',()=>checkWorkspace(auth.currentUser));
  handle('vendor-step','submit',()=>activate(false));
  handle('demo-workspace','click',()=>activate(true));
  handle('signout','click',async () => {
    workspace = undefined; lookupUid = undefined;
    await sdk.signOut(auth);
    for (const key of Object.keys(localStorage)) if (key.startsWith('adventure-')) localStorage.removeItem(key);
    credentialForm.reset(); el('phone-step').reset(); el('code-step').reset();
    confirmation = null; creating = false;
  });
  sdk.onAuthStateChanged(auth,render);
  render();
})().catch(() => { document.getElementById('description').textContent = 'Account settings could not be loaded. Check your connection and reload.'; });
