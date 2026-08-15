(function(){
  "use strict";

  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const Haptics = isNative && window.Capacitor.Plugins ? window.Capacitor.Plugins.Haptics : null;
  const CapGeo = isNative && window.Capacitor.Plugins ? window.Capacitor.Plugins.Geolocation : null;

  // ---------- Referencias UI ----------
  const screenConfig = document.getElementById('screen-config');
  const screenAuth = document.getElementById('screen-auth');
  const screenMain = document.getElementById('screen-main');

  const cfgInput = document.getElementById('cfg-input');
  const cfgError = document.getElementById('cfg-error');
  const cfgSaveBtn = document.getElementById('cfg-save');
  const cfgResetBtn = document.getElementById('cfg-reset');

  const authTitle = document.getElementById('auth-title');
  const authEmail = document.getElementById('auth-email');
  const authPass = document.getElementById('auth-pass');
  const authError = document.getElementById('auth-error');
  const authSubmit = document.getElementById('auth-submit');
  const authToggle = document.getElementById('auth-toggle');

  const logoutBtn = document.getElementById('logout-btn');
  const statusPill = document.getElementById('status-pill');
  const reminderBanner = document.getElementById('reminder-banner');
  const intervalInput = document.getElementById('interval-input');
  const startBtn = document.getElementById('start-btn');
  const stopBtn = document.getElementById('stop-btn');
  const trackError = document.getElementById('track-error');
  const liveCard = document.getElementById('live-card');
  const statDistance = document.getElementById('stat-distance');
  const statSteps = document.getElementById('stat-steps');
  const statTime = document.getElementById('stat-time');
  const statNext = document.getElementById('stat-next');
  const historyList = document.getElementById('history-list');

  const STORAGE_KEY = 'sendero-firebase-config';

  let isRegisterMode = false;
  let auth = null;
  let db = null;
  let currentUser = null;

  // ---------- Estado de seguimiento ----------
  let tracking = false;
  let watchId = null;
  let motionHandler = null;
  let reminderTimer = null;
  let tickTimer = null;
  let sessionStart = null;
  let lastPos = null;
  let totalDistanceKm = 0;
  let stepCount = 0;
  let nextReminderAt = null;
  let stepAccelBuffer = [];
  let lastStepTime = 0;

  function showError(el, msg){ el.textContent = msg || ''; }

  // ================= PASO 1: Config Firebase =================
  function tryLoadStoredConfig(){
    const raw = localStorage.getItem(STORAGE_KEY);
    if(raw){
      initFirebase(raw);
    } else {
      screenConfig.hidden = false;
    }
  }

  function initFirebase(jsonString){
    let cfg;
    try{
      cfg = JSON.parse(jsonString);
    }catch(e){
      showError(cfgError, 'Ese texto no es un JSON válido. Revisa que copiaste el objeto completo.');
      screenConfig.hidden = false;
      return;
    }
    try{
      const app = firebase.initializeApp(cfg);
      auth = firebase.auth();
      db = firebase.firestore();
    }catch(e){
      showError(cfgError, 'No se pudo inicializar Firebase: ' + e.message);
      screenConfig.hidden = false;
      return;
    }
    screenConfig.hidden = true;
    auth.onAuthStateChanged(onAuthChanged);
  }

  cfgSaveBtn.addEventListener('click', () => {
    showError(cfgError, '');
    const raw = cfgInput.value.trim();
    if(!raw){ showError(cfgError, 'Pega tu configuración de Firebase primero.'); return; }
    try{
      JSON.parse(raw);
    }catch(e){
      showError(cfgError, 'JSON inválido. Revisa comas y llaves.');
      return;
    }
    localStorage.setItem(STORAGE_KEY, raw);
    initFirebase(raw);
  });

  cfgResetBtn.addEventListener('click', () => {
    localStorage.removeItem(STORAGE_KEY);
    location.reload();
  });

  // ================= PASO 2: Auth =================
  authToggle.addEventListener('click', () => {
    isRegisterMode = !isRegisterMode;
    authTitle.textContent = isRegisterMode ? 'Crea tu cuenta' : 'Inicia sesión';
    authSubmit.textContent = isRegisterMode ? 'Registrarme' : 'Entrar';
    authToggle.textContent = isRegisterMode ? '¿Ya tienes cuenta? Inicia sesión' : '¿No tienes cuenta? Regístrate';
    showError(authError, '');
  });

  authSubmit.addEventListener('click', async () => {
    showError(authError, '');
    const email = authEmail.value.trim();
    const pass = authPass.value;
    if(!email || !pass){ showError(authError, 'Completa correo y contraseña.'); return; }
    authSubmit.disabled = true;
    try{
      if(isRegisterMode){
        await auth.createUserWithEmailAndPassword(email, pass);
      } else {
        await auth.signInWithEmailAndPassword(email, pass);
      }
    }catch(e){
      showError(authError, traduceErrorFirebase(e));
    }finally{
      authSubmit.disabled = false;
    }
  });

  function traduceErrorFirebase(e){
    const c = e.code || '';
    if(c.includes('email-already-in-use')) return 'Ese correo ya está registrado.';
    if(c.includes('invalid-email')) return 'Correo inválido.';
    if(c.includes('weak-password')) return 'La contraseña debe tener al menos 6 caracteres.';
    if(c.includes('user-not-found') || c.includes('wrong-password') || c.includes('invalid-credential')) return 'Correo o contraseña incorrectos.';
    return 'Ocurrió un error: ' + e.message;
  }

  function onAuthChanged(user){
    currentUser = user;
    if(user){
      screenAuth.hidden = true;
      screenMain.hidden = false;
      loadHistory();
    } else {
      screenAuth.hidden = false;
      screenMain.hidden = true;
      stopTracking(false);
    }
  }

  logoutBtn.addEventListener('click', () => { auth.signOut(); });

  // ================= PASO 3: Seguimiento =================
  function haversineKm(lat1, lon1, lat2, lon2){
    const R = 6371;
    const dLat = (lat2-lat1) * Math.PI/180;
    const dLon = (lon2-lon1) * Math.PI/180;
    const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)**2;
    const c = 2*Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R*c;
  }

  function fmtTime(sec){
    const m = Math.floor(sec/60).toString().padStart(2,'0');
    const s = Math.floor(sec%60).toString().padStart(2,'0');
    return m+':'+s;
  }

  async function requestMotionPermission(){
    if(typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function'){
      try{
        const res = await DeviceMotionEvent.requestPermission();
        return res === 'granted';
      }catch(e){ return false; }
    }
    return true;
  }

  async function vibrateReminder(){
    if(Haptics){
      // Nativo (Android/iOS vía Capacitor): tres golpes de impacto
      try{
        await Haptics.impact({ style: 'HEAVY' });
        setTimeout(() => Haptics.impact({ style: 'HEAVY' }), 350);
        setTimeout(() => Haptics.impact({ style: 'HEAVY' }), 700);
        return;
      }catch(e){ /* cae a web API */ }
    }
    if(navigator.vibrate){
      navigator.vibrate([400,150,400,150,400]);
    }
  }

  async function startTracking(){
    showError(trackError, '');
    const minutes = parseFloat(intervalInput.value);
    if(!minutes || minutes <= 0){ showError(trackError, 'Pon un intervalo válido en minutos.'); return; }

    const motionOk = await requestMotionPermission();
    if(!motionOk){
      showError(trackError, 'No se concedió permiso de movimiento; los pasos no se contarán, pero el GPS y el recordatorio sí funcionarán.');
    }

    tracking = true;
    sessionStart = Date.now();
    totalDistanceKm = 0;
    stepCount = 0;
    lastPos = null;
    stepAccelBuffer = [];
    lastStepTime = 0;

    startBtn.hidden = true;
    stopBtn.hidden = false;
    liveCard.hidden = false;
    statusPill.textContent = 'Activo';
    statusPill.classList.add('live');
    intervalInput.disabled = true;

    // GPS: usa el plugin nativo de Capacitor si está disponible, si no, la Web API
    if(CapGeo){
      try{
        const perm = await CapGeo.requestPermissions();
        if(perm.location !== 'granted' && perm.coarseLocation !== 'granted'){
          showError(trackError, 'Permiso de ubicación denegado.');
        }
      }catch(e){}
      watchId = await CapGeo.watchPosition({ enableHighAccuracy:true, timeout:15000 }, (pos, err) => {
        if(err){ showError(trackError, 'GPS: ' + err.message); return; }
        handleGpsPoint(pos.coords.latitude, pos.coords.longitude);
      });
    } else if('geolocation' in navigator){
      watchId = navigator.geolocation.watchPosition(pos => {
        handleGpsPoint(pos.coords.latitude, pos.coords.longitude);
      }, err => {
        showError(trackError, 'GPS: ' + err.message);
      }, { enableHighAccuracy:true, maximumAge:1000, timeout:15000 });
    } else {
      showError(trackError, 'Este dispositivo no soporta GPS.');
    }

    // Acelerómetro -> pasos (detección simple de picos, Web API estándar)
    motionHandler = (event) => {
      const acc = event.accelerationIncludingGravity || event.acceleration;
      if(!acc || acc.x === null) return;
      const mag = Math.sqrt((acc.x||0)**2 + (acc.y||0)**2 + (acc.z||0)**2);
      stepAccelBuffer.push(mag);
      if(stepAccelBuffer.length > 5) stepAccelBuffer.shift();
      const avg = stepAccelBuffer.reduce((a,b)=>a+b,0) / stepAccelBuffer.length;
      const now = Date.now();
      if(mag - avg > 3.2 && (now - lastStepTime) > 300){
        stepCount++;
        lastStepTime = now;
        statSteps.textContent = stepCount;
      }
    };
    window.addEventListener('devicemotion', motionHandler);

    // Recordatorio periódico
    const intervalMs = minutes * 60 * 1000;
    nextReminderAt = Date.now() + intervalMs;
    reminderTimer = setInterval(() => {
      triggerReminder();
      nextReminderAt = Date.now() + intervalMs;
    }, intervalMs);

    tickTimer = setInterval(() => {
      const elapsed = (Date.now() - sessionStart) / 1000;
      statTime.textContent = fmtTime(elapsed);
      const remain = Math.max(0, Math.round((nextReminderAt - Date.now())/1000));
      statNext.textContent = fmtTime(remain);
    }, 1000);
  }

  function handleGpsPoint(latitude, longitude){
    if(lastPos){
      const d = haversineKm(lastPos.lat, lastPos.lon, latitude, longitude);
      if(d > 0.0005 && d < 0.5){
        totalDistanceKm += d;
      }
    }
    lastPos = { lat: latitude, lon: longitude };
    statDistance.textContent = totalDistanceKm.toFixed(2);
  }

  function triggerReminder(){
    vibrateReminder();
    reminderBanner.classList.add('show');
    setTimeout(() => reminderBanner.classList.remove('show'), 8000);
  }

  async function stopTracking(shouldSave){
    if(!tracking) return;
    tracking = false;

    if(watchId !== null){
      if(CapGeo){ try{ await CapGeo.clearWatch({ id: watchId }); }catch(e){} }
      else if(navigator.geolocation){ navigator.geolocation.clearWatch(watchId); }
      watchId = null;
    }
    if(motionHandler){ window.removeEventListener('devicemotion', motionHandler); motionHandler = null; }
    if(reminderTimer){ clearInterval(reminderTimer); reminderTimer = null; }
    if(tickTimer){ clearInterval(tickTimer); tickTimer = null; }

    startBtn.hidden = false;
    stopBtn.hidden = true;
    statusPill.textContent = 'Detenido';
    statusPill.classList.remove('live');
    intervalInput.disabled = false;

    if(shouldSave && sessionStart && (totalDistanceKm > 0 || stepCount > 0)){
      const durationSec = Math.round((Date.now() - sessionStart)/1000);
      const session = {
        distanceKm: Math.round(totalDistanceKm*100)/100,
        steps: stepCount,
        durationSec,
        date: new Date().toISOString()
      };
      try{
        if(currentUser && db){
          await db.collection('users').doc(currentUser.uid).collection('sessions').add(session);
        }
      }catch(e){ /* si falla Firestore, no interrumpe la UI */ }
      loadHistory();
    }
  }

  startBtn.addEventListener('click', startTracking);
  stopBtn.addEventListener('click', () => stopTracking(true));

  async function loadHistory(){
    if(!currentUser || !db) return;
    try{
      const snap = await db.collection('users').doc(currentUser.uid).collection('sessions')
        .orderBy('date','desc').limit(10).get();
      if(snap.empty){
        historyList.innerHTML = '<p style="color:var(--paper-dim); font-size:13px;">Aún no hay caminatas registradas.</p>';
        return;
      }
      historyList.innerHTML = '';
      snap.forEach(doc => {
        const s = doc.data();
        const d = new Date(s.date);
        const row = document.createElement('div');
        row.className = 'history-item';
        row.innerHTML = `<span>${s.distanceKm.toFixed(2)} km · ${s.steps} pasos</span><span class="d">${d.toLocaleDateString()} ${d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</span>`;
        historyList.appendChild(row);
      });
    }catch(e){
      historyList.innerHTML = '<p style="color:var(--paper-dim); font-size:13px;">No se pudo cargar el historial.</p>';
    }
  }

  // ---------- Arranque ----------
  tryLoadStoredConfig();
})();
