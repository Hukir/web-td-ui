// client.js — WebSocket client for TD Web Server DAT
// Adds persistence (localStorage) for Loop, Cues, and Projector states.
// Override WS via ?ws=ws://<TD-IP>:<PORT>
(function(){
  // --- WebSocket URL ------------------------------------------------------
  function param(name){ return new URLSearchParams(location.search).get(name); }
  const WS_URL = param('ws') || window.CLIENT_WS || 'ws://127.0.0.1:9980';
  console.log('[client] WS_URL =', WS_URL);

  // --- DOM refs ------------------------------------------------------------
  const wsDot    = document.getElementById('wsDot');
  const wsLabel  = document.getElementById('wsLabel');
  const progress = document.getElementById('progress');
  const tc       = document.getElementById('tc');
  const timeline = document.querySelector('.timeline');
  const linkAll  = document.getElementById('linkAll');
  const loopBtn  = document.getElementById('tglLoop');

  const btnWhite = document.getElementById('tglWhite');
  const btnBlack = document.getElementById('tglBlack');
  const btnCal   = document.getElementById('tglCal');

  // --- Persistence ---------------------------------------------------------
  const STORE_KEY = 'showctl:v1:state';

  function getPressed(el){ return !!el && el.getAttribute('aria-pressed')==='true'; }
  function setPressed(el, on){ if(el){ el.setAttribute('aria-pressed', String(on)); } }

  function saveStore(){
    const saved = {
      loop: getPressed(loopBtn),
      cues: {
        all_white : getPressed(btnWhite),
        blackout  : getPressed(btnBlack),
        calibration: getPressed(btnCal)
      },
      proj: projState   // { "1":{power,shutter}, ... }
    };
    try{ localStorage.setItem(STORE_KEY, JSON.stringify(saved)); }catch(_){}
  }

  function loadStore(){
    try{
      const raw = localStorage.getItem(STORE_KEY);
      if(!raw) return null;
      return JSON.parse(raw);
    }catch(_){ return null; }
  }

  function syncToTDFromStore(saved){
    if(!saved) return;

    // Loop
    if(typeof saved.loop==='boolean'){
      safeSend({ type:'cue', cmd:'Loop', value: saved.loop, comportement:'toggle' });
    }

    // Cues
    if(saved.cues){
      if(typeof saved.cues.all_white==='boolean')
        safeSend({ type:'cue', cmd:'all_white',   value: saved.cues.all_white,   comportement:'toggle' });
      if(typeof saved.cues.blackout==='boolean')
        safeSend({ type:'cue', cmd:'blackout',    value: saved.cues.blackout,    comportement:'toggle' });
      if(typeof saved.cues.calibration==='boolean')
        safeSend({ type:'cue', cmd:'calibration', value: saved.cues.calibration, comportement:'toggle' });
    }

    // Projectors
    if(saved.proj){
      Object.keys(saved.proj).forEach(pid=>{
        const st = saved.proj[pid] || {};
        if(typeof st.power==='boolean'){
          const cmd = st.power ? 'pwrOn' : 'pwrOff';
          safeSend({ type:'proj', role:'power', cmd, value: st.power, targets:[Number(pid)], comportement:'toggle' });
        }
        if(typeof st.shutter==='boolean'){
          const cmd = st.shutter ? 'shuon' : 'shuoff';
          safeSend({ type:'proj', role:'shutter', cmd, value: st.shutter, targets:[Number(pid)], comportement:'toggle' });
        }
      });
    }
  }

  // --- State ---------------------------------------------------------------
  let ws, wsOpen=false;
  let tSec=0;            // current seconds
  let durSec=25*60;      // total length seconds (fallback)
  const projState = {};  // pid -> { power:boolean, shutter:boolean }

  // --- Helpers -------------------------------------------------------------
  const z2 = (n)=> String(n).padStart(2,'0');
  function secondsToMMSSFF(sec){
    sec = Math.max(0, sec);
    const m = Math.floor(sec/60);
    const s = Math.floor(sec%60);
    const f = Math.floor((sec - Math.floor(sec)) * 30); // purely visual
    return `${z2(m)}:${z2(s)}:${z2(f)}`;
  }
  function renderTimeline(){
    if(progress){
      const pct = durSec>0 ? (tSec/durSec)*100 : 0;
      progress.style.width = Math.max(0, Math.min(100, pct)) + '%';
    }
    if(tc){ tc.textContent = `${secondsToMMSSFF(tSec)} / ${secondsToMMSSFF(durSec)}`; }
  }
  function setWSState(open){
    wsOpen = open;
    if(wsDot){ wsDot.classList.remove('ok','bad'); wsDot.classList.add(open?'ok':'bad'); }
    if(wsLabel){ wsLabel.textContent = open ? 'connected' : 'disconnected'; }
  }
  function safeSend(obj){ if(wsOpen && ws && ws.readyState===1){ ws.send(JSON.stringify(obj)); } }

  // Accept JSON or Python-style dict strings
  function parseTDMessage(raw){
    try{ return JSON.parse(raw); }catch(_){}
    const fixed = raw.replace(/'/g,'"').replace(/\bNone\b/g,'null').replace(/\bTrue\b/g,'true').replace(/\bFalse\b/g,'false');
    try{ return JSON.parse(fixed); }catch(_){ return null; }
  }

  // --- Connect & receive --------------------------------------------------
  function connect(){
    ws = new WebSocket(WS_URL);
    ws.addEventListener('open', ()=>{
      setWSState(true);
      safeSend({type:'debug', msg:'browser connected', comportement:'reload', cmd:'reload'});
      // After connection is up, push saved state back to TD
      const saved = loadStore();
      syncToTDFromStore(saved);
    });
    ws.addEventListener('close', ()=>{ setWSState(false); setTimeout(connect, 800); });
    ws.addEventListener('error', ()=>{ setWSState(false); try{ws.close()}catch(_){}});
    ws.addEventListener('message', (evt)=>{
      const msg = parseTDMessage(evt.data);
      if(!msg) return;

      if(msg.type==='timeline_state'){
        if(typeof msg.length==='number') durSec = Math.max(0.001, msg.length);
        if(typeof msg.seconds==='number') tSec = Math.max(0, Math.min(durSec, msg.seconds));
        renderTimeline();
      }

      // cue_state echo (Loop)
      if(msg.type==='cue_state' && msg.cmd==='Loop' && typeof msg.value==='boolean'){
        setLoopUI(msg.value);
        saveStore();
      }

      // projector state echo
      if(msg.type==='proj_state' && (msg.pid!=null)){
        const pid = String(msg.pid);
        projState[pid] = projState[pid] || {power:false, shutter:false};
        if(typeof msg.power==='boolean')   projState[pid].power   = msg.power;
        if(typeof msg.shutter==='boolean') projState[pid].shutter = msg.shutter;
        updateProjUI(pid);
        saveStore();
      }
    });
  }
  connect();

  // --- Timeline buttons → TD ---------------------------------------------
  function bind(id, payload){ const el=document.getElementById(id); if(el) el.addEventListener('click', ()=> safeSend(payload())); }
  bind('btnPlay',    ()=>({type:'timeline', cmd:'Play',    comportement:'pulse'}));
  bind('btnPause',   ()=>({type:'timeline', cmd:'Pause',   comportement:'pulse'}));
  bind('btnRestart', ()=>({type:'timeline', cmd:'Restart', comportement:'pulse'}));

  // --- Loop toggle (color-only state) -------------------------------------
  function setLoopUI(on){
    if(!loopBtn) return;
    loopBtn.setAttribute('aria-pressed', String(on));
    loopBtn.classList.toggle('loop-on', on);   // ON = accent color (via CSS)
  }
  if(loopBtn){
    if(!loopBtn.hasAttribute('aria-pressed')) loopBtn.setAttribute('aria-pressed','false');
    // Restore from store before initial paint
    const saved = loadStore();
    if(saved && typeof saved.loop==='boolean') setLoopUI(saved.loop);
    else setLoopUI(loopBtn.getAttribute('aria-pressed')==='true');

    loopBtn.addEventListener('click', ()=>{
      const on = loopBtn.getAttribute('aria-pressed')==='true';
      const next = !on;
      setLoopUI(next);
      saveStore();
      safeSend({ type:'cue', cmd:'Loop', value: next, comportement:'toggle' });
    });
  }

  // --- Cue toggles (Cues panel) -------------------------------------------
  function bindCueToggle(id, cmd){
    const el = document.getElementById(id);
    if(!el) return;
    el.classList.add('toggle');
    if(!el.hasAttribute('aria-pressed')) el.setAttribute('aria-pressed','false');

    // Restore from store
    const saved = loadStore();
    if(saved && saved.cues && typeof saved.cues[cmd]==='boolean'){
      setPressed(el, saved.cues[cmd]);
    }

    el.addEventListener('click', ()=>{
      const next = !(el.getAttribute('aria-pressed')==='true');
      setPressed(el, next);
      saveStore();
      safeSend({ type:'cue', cmd, value: next, comportement:'toggle' });
    });
  }
  bindCueToggle('tglWhite','all_white');
  bindCueToggle('tglBlack','blackout');
  bindCueToggle('tglCal','calibration');

  // --- Projector fused toggles -------------------------------------------
  function allPids(){
    const set = new Set();
    document.querySelectorAll('[data-pid]').forEach(b=> set.add(String(b.getAttribute('data-pid'))));
    return Array.from(set).sort((a,b)=> Number(a)-Number(b));
  }
  function targetsFor(pid){ return (linkAll && linkAll.checked) ? allPids().map(Number) : [Number(pid)]; }

  function updateProjUI(pid){
    const st = projState[pid] || {power:false, shutter:false};

    const pBtn = document.querySelector(`button[data-role="power"][data-pid="${pid}"]`);
    if(pBtn){
      pBtn.classList.add('toggle');
      pBtn.setAttribute('aria-pressed', String(st.power));
      pBtn.textContent = st.power ? 'Power On' : 'Power Off';
      pBtn.classList.remove('ok','danger');
      pBtn.classList.add(st.power ? 'ok' : 'danger'); // ON green, OFF red
    }

    const sBtn = document.querySelector(`button[data-role="shutter"][data-pid="${pid}"]`);
    if(sBtn){
      sBtn.classList.add('toggle');
      sBtn.setAttribute('aria-pressed', String(st.shutter));
      sBtn.textContent = st.shutter ? 'Shutter On' : 'Shutter Off';
    }
  }

  function applyProjState(pids, role, next){
    pids.forEach(pid=>{
      const id = String(pid);
      projState[id] = projState[id] || {power:false, shutter:false};
      projState[id][role] = next;
      updateProjUI(id);
    });
    saveStore();
    const cmd = (role==='power') ? (next ? 'pwrOn' : 'pwrOff') : (next ? 'shuon' : 'shuoff');
    safeSend({ type:'proj', role, cmd, value: next, targets: pids.map(Number), comportement:'toggle' });
  }

  // Restore projector states from store before wiring clicks
  (function restoreProj(){
    const saved = loadStore();
    if(saved && saved.proj){
      Object.keys(saved.proj).forEach(pid=>{
        projState[pid] = { power: !!saved.proj[pid].power, shutter: !!saved.proj[pid].shutter };
        updateProjUI(pid);
      });
    }else{
      // init defaults for any pids present in DOM
      allPids().forEach(pid=>{
        projState[pid] = projState[pid] || {power:false, shutter:false};
        updateProjUI(pid);
      });
    }
  })();

  document.querySelectorAll('button[data-role="power"]').forEach(btn=>{
    if(!btn.hasAttribute('aria-pressed')) btn.setAttribute('aria-pressed','false');
    btn.addEventListener('click', ()=>{
      const pid = btn.getAttribute('data-pid');
      const current = btn.getAttribute('aria-pressed')==='true';
      applyProjState(targetsFor(pid), 'power', !current);
    });
  });
  document.querySelectorAll('button[data-role="shutter"]').forEach(btn=>{
    if(!btn.hasAttribute('aria-pressed')) btn.setAttribute('aria-pressed','false');
    btn.addEventListener('click', ()=>{
      const pid = btn.getAttribute('data-pid');
      const current = btn.getAttribute('aria-pressed')==='true';
      applyProjState(targetsFor(pid), 'shutter', !current);
    });
  });

  // --- Click-to-seek on timeline -----------------------------------------
  if(timeline){
    function seekFromClientX(clientX){
      const rect = timeline.getBoundingClientRect();
      const x = Math.min(Math.max(clientX - rect.left, 0), rect.width);
      const ratio = rect.width>0 ? (x/rect.width) : 0;
      const target = Math.max(0, Math.min(durSec, ratio*durSec));
      tSec = target; // optimistic UI
      renderTimeline();
      safeSend({ type:'timeline', cmd:'Seek', val: target, comportement:'set' });
    }
    timeline.addEventListener('click', (e)=> seekFromClientX(e.clientX));
    timeline.addEventListener('touchstart', (e)=>{ if(e.touches && e.touches.length){ seekFromClientX(e.touches[0].clientX); } }, {passive:true});
  }

  // Expose tiny console API
  window.TDClient = {
    send: safeSend,
    setWS(url){ window.CLIENT_WS=url; location.reload(); },
    state(){ return { wsOpen, tSec, durSec, projState, saved: loadStore() }; }
  };

  renderTimeline();
})();
