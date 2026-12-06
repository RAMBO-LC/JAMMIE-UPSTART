'use strict';
(async () => {
  const el = id => document.getElementById(id);
  const status = el('status');
  const params = new URLSearchParams(location.search);
  const vendor = params.get('role') === 'vendor' || params.get('next')?.startsWith('/business.html');
  let next = new URL(vendor ? '/business.html#ai/controls' : '/', location.origin);
  try { if (params.get('next')) next = new URL(params.get('next'), location.origin); } catch { /* Use the role destination. */ }
  el(vendor ? 'vendor-account' : 'customer-account').setAttribute('aria-current','page');
  if (vendor) el('continue').textContent = 'Open my dashboard';
  const destination = next.origin === location.origin && ['/', '/index.html', '/business.html'].includes(next.pathname) ? next.href : '/';
  el('continue').href = destination;
  let creating = params.get('mode') !== 'signin', confirmation, verifier, busy = false;
  el('retry-settings').onclick = () => location.reload();
  const {config, auth, sdk} = await window.encoreSession;
  if (!auth) {
    el('title').textContent = vendor ? 'Vendor demo access' : 'Customer demo access';
    el('description').textContent = 'Hosted demo access is ready. Continue to open the catalogue or Vendor A workspace.';
    if (!auth && config.signupUrl) {
      el('continue').href = config.signupUrl + (vendor ? '?role=vendor' : '');
      el('continue').textContent = 'Check account availability';
    } else {
      el('retry-settings').hidden = true;
      el('continue').href = destination;
      el('continue').textContent = vendor ? 'Open Vendor A dashboard' : 'Browse adventures';
    }
    el('continue').hidden = false;
    return;
  }
  const credentialForm = el('credentials');
  const password = credentialForm.elements.password;
  const businessIntro = el('business-step').querySelector('p').textContent;
  let formUid;
  let canRegister = false;
  let workspace, lookupUid, lookupError = false;
  async function checkWorkspace(user) {
    lookupUid = user.uid;
    lookupError = false;
    try {
      const response = await window.aidexFetch('/api/workspace');
      if (!response.ok) throw Error();
      const result = await response.json();
      if (auth.currentUser?.uid === user.uid) { workspace = result.vendor; canRegister = result.can_register; }
    } catch {
      if (auth.currentUser?.uid === user.uid) lookupError = true;
    }
    render();
  }
  function render() {
    const user = auth.currentUser;
    if (formUid !== user?.uid) {
      el('business-step').reset(); el('vendor-step').reset();
      el('business-step').querySelector('p').textContent = businessIntro;
      formUid = user?.uid;
    }
    if (lookupUid && lookupUid !== user?.uid) { workspace = undefined; lookupUid = undefined; lookupError = false; canRegister = false; }
    for (const id of ['credentials','email-step','phone-step','code-step','vendor-step','business-step','workspace-retry','continue']) el(id).hidden = true;
    el('signout').hidden = !user;
    el('auth-mode').hidden = !!user;
    const step = !user ? 'credentials' : config.emulator ? 'continue' : !user.emailVerified ? 'email-step' : !user.phoneNumber ? (confirmation ? 'code-step' : 'phone-step') : 'continue';
    if (vendor && step === 'continue' && !workspace) {
      if (lookupUid !== user.uid) checkWorkspace(user);
      if (workspace === null) {
        el('title').textContent = 'Connect your business';
        el('description').textContent = 'Use your existing account to publish your business, or accept an invitation below.';
        el('business-step').hidden = false;
        el('vendor-step').hidden = false;
        el('progress').textContent = 'Business access';
      } else {
        el('title').textContent = 'Your workspace';
        el('description').textContent = lookupError ? 'Your workspace could not be loaded.' : 'Checking your business access…';
        el('workspace-retry').hidden = !lookupError;
      }
      return;
    }
    el(step).hidden = false;
    if (vendor && step === 'continue' && workspace && canRegister) {
      el('business-step').hidden = false;
      el('business-step').querySelector('p').textContent = 'You currently have access to a shared demo business. Publishing your own business replaces that dashboard assignment for your account. The shared business and its data stay intact.';
    }
    el('progress').textContent = ({
      credentials: creating ? 'Step 1 of 3 · Account details' : 'Sign in',
      'email-step': 'Step 2 of 3 · Email verification',
      'phone-step': 'Step 3 of 3 · Mobile verification',
      'code-step': 'Step 3 of 3 · Mobile verification',
      continue: 'Verification complete'
    })[step];
    el('title').textContent = {
      credentials:creating ? (vendor ? 'Create your vendor account' : 'Create your customer account') : 'Welcome back',
      'email-step':'Check your email', 'phone-step':'Verify your mobile number',
      'code-step':'Enter your code', continue:'Your account is ready'
    }[step];
    el('description').textContent = {
      credentials:vendor ? 'Sign in or register to manage your assistant, enquiries and seats.' : creating ? 'Save your trips, vendor conversations and operator replies in one place.' : 'Sign in to pick up your conversations.',
      'email-step':'Open the verification link for ' + (user?.email || '') + ', then return here.',
      'phone-step':'Link your mobile number to this account. You can choose WhatsApp updates for individual enquiries.',
      'code-step':'Enter the six-digit code sent to ' + el('phone-step').elements.phone.value.trim() + '.',
      continue:'Signed in as ' + (user?.email || '') + '. Your email and mobile number are verified.'
    }[step];
    if (config.emulator) {
      el('progress').textContent = 'Local evaluator demo';
      el('description').textContent = user ? 'Signed in locally as ' + user.email : 'Use a fictional email and a password for this local demo.';
    }
    el('create-mode').setAttribute('aria-pressed',String(creating));
    el('login-mode').setAttribute('aria-pressed',String(!creating));
    el('submit-email').textContent = creating ? 'Create account' : 'Sign in';
    el('reset-password').hidden = creating || !!config.emulator;
    password.minLength = creating ? 6 : 1;
    el('password-help').hidden = !creating;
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
        const signInMismatch = 'The email and password do not match. Use Show to check the password, including capitals and any spaces.';
        const messages = {'auth/invalid-credential':signInMismatch, 'auth/wrong-password':signInMismatch, 'auth/user-not-found':signInMismatch, 'auth/email-already-in-use':'This email already has an account. Sign in to continue.', 'auth/credential-already-in-use':'That number is already linked to another account.', 'auth/invalid-verification-code':'That code did not match. Try again.', 'auth/code-expired':'This code has expired. Request another code.', 'auth/too-many-requests':'Too many attempts. Please try again later.', 'auth/weak-password':'Choose a stronger password of at least six characters.'};
        status.textContent = messages[err.code] || ('Could not complete this step. Please retry.' + (err.code ? ' (' + err.code + ')' : ''));
      } finally { busy = false; button.disabled = false; render(); }
    });
  }
  function maskPassword(visible) {
    password.type = visible ? 'text' : 'password';
    el('show-password').textContent = visible ? 'Hide' : 'Show';
    el('show-password').setAttribute('aria-label',visible ? 'Hide password' : 'Show password');
    el('show-password').setAttribute('aria-pressed',String(visible));
  }
  el('show-password').onclick = () => maskPassword(password.type === 'password');
  for (const [id, create] of [['create-mode',true],['login-mode',false]]) {
    handle(id,'click',() => {
      if(creating !== create) {creating = create; password.value = ''; maskPassword(false);}
      credentialForm.elements.email.focus();
    });
  }
  handle('credentials','submit',async () => {
    const email = credentialForm.elements.email.value.trim();
    if (creating) {
      const {user} = await sdk.createUserWithEmailAndPassword(auth,email,password.value);
      if (!config.emulator) await sdk.sendEmailVerification(user);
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
    const phone = el('phone-step').elements.phone;
    phone.value = phone.value.replace(/[\s()-]/g,'');
    if(!/^\+[1-9]\d{7,14}$/.test(phone.value)) {
      status.textContent = 'Include the country code, for example +91 followed by your mobile number.';
      phone.focus();
      return;
    }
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
  async function activate() {
    const response = await window.aidexFetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'activate-workspace',invite:el('vendor-step').elements.invite.value.trim()})});
    const result = await response.json();
    if (!response.ok) {status.textContent = result.error || 'Could not activate this workspace.';return;}
    workspace = result.vendor;
    await checkWorkspace(auth.currentUser);
    el('vendor-step').reset();
  }
  handle('workspace-retry','click',()=>checkWorkspace(auth.currentUser));
  handle('vendor-step','submit',activate);
  handle('business-step','submit',async () => {
    const data = Object.fromEntries(new FormData(el('business-step')));
    delete data.registration_files; delete data.safety_files;
    const response = await window.aidexFetch('/api/action', {method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...data,action:'register-business'})});
    const result = await response.json();
    if (!response.ok) { status.textContent = result.error || 'Could not publish your business. Please retry.'; return; }
    workspace = result.vendor;
    for (const key of ['registration_files','safety_files']) {
      for (const file of el('business-step').elements[key].files) {
        if (file.size > 8*1024*1024) { status.textContent='Business registered. Upload documents under 8 MB from Workspace.'; location.assign('/business.html#ai/controls'); return; }
        const content = await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=reject;r.readAsDataURL(file);});
        const upload=await window.aidexFetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'workspace-upload',vendor:workspace,kind:'document',name:key+': '+file.name,mime:file.type,content})});
        if(!upload.ok) {status.textContent='Business registered, but a document upload failed. Open Workspace to retry.';return;}
      }
    }
    el('business-step').reset();
    location.assign('/business.html#ai/controls');
  });
  handle('signout','click',async () => {
    workspace = undefined; lookupUid = undefined;
    await sdk.signOut(auth);
    for (const key of Object.keys(localStorage)) if (key.startsWith('adventure-')) localStorage.removeItem(key);
    credentialForm.reset(); el('phone-step').reset(); el('code-step').reset();
    confirmation = null; creating = false; maskPassword(false);
  });
  sdk.onAuthStateChanged(auth,render);
  render();
})().catch(() => { document.getElementById('description').textContent = 'Account settings could not be loaded. Check your connection and try again.'; document.getElementById('retry-settings').hidden = false; });
