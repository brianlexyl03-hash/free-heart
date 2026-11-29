const app = document.getElementById('app');
const KEY = 'free.music.library.v2';
const PREF_KEY = 'free.radio.preferences.v1';
const state = { tracks: [], queue: [], index: -1, tab: 'discover', query: '', loading: false, shuffle: false, repeat: false, autoplay: true, station: null, liveStation: null };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = (n) => { n = Math.max(0, Number(n) || 0); return Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0'); };
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{"liked":[],"playlists":[]}'); } catch { return {liked:[],playlists:[]}; } };
const save = (data) => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {} };
const readPrefs = () => { try { return JSON.parse(localStorage.getItem(PREF_KEY) || '{"disliked":[],"thumbs":{}}'); } catch { return {disliked:[],thumbs:{}}; } };
const savePrefs = (v) => { try { localStorage.setItem(PREF_KEY, JSON.stringify(v)); } catch {} };
let library = read();
let prefs = readPrefs();
let audio = document.getElementById('free-music-audio');
if (!audio) { audio = document.createElement('audio'); audio.id = 'free-music-audio'; audio.preload = 'none'; audio.crossOrigin = 'anonymous'; audio.setAttribute('playsinline',''); document.body.appendChild(audio); }
let bar = document.getElementById('free-music-bar');
if (!bar) {
  bar = document.createElement('aside'); bar.id = 'free-music-bar'; bar.className = 'music-player-bar'; bar.hidden = true;
  bar.innerHTML = '<img class="music-bar-art" alt=""><div class="music-bar-meta"><b class="music-bar-title"></b><small class="music-bar-artist"></small><input class="music-bar-seek" type="range" min="0" max="1000" value="0" aria-label="Seek"></div><button data-music-action="shuffle" aria-label="Toggle shuffle">⤨</button><button data-music-action="prev" aria-label="Previous">|◀</button><button data-music-action="toggle" aria-label="Play or pause">▶</button><button data-music-action="next" aria-label="Next">▶|</button><button data-music-action="repeat" aria-label="Toggle repeat">↻</button><button data-music-action="close" aria-label="Close player">×</button>';
  document.body.appendChild(bar);
}
const current = () => state.queue[state.index] || null;
function paintBar() {
  const t = current() || state.liveStation;
  bar.hidden = !t;
  if (!t) return;
  bar.querySelector('.music-bar-art').src = t.artwork || t.favicon || '';
  bar.querySelector('.music-bar-title').textContent = t.title || t.name || 'Live radio';
  bar.querySelector('.music-bar-artist').textContent = t.artist || t.country || t.name || 'Free Heart Radio';
  bar.querySelector('[data-music-action="toggle"]').textContent = audio.paused ? '▶' : 'Ⅱ';
  bar.querySelector('.music-bar-seek').hidden = Boolean(state.liveStation);
}
function mediaSession(t) {
  if (!('mediaSession' in navigator) || !t) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({title:t.title || t.name,artist:t.artist || t.country || 'Free Heart',album:state.station?.name || 'Free Heart',artwork:(t.artwork || t.favicon)?[{src:t.artwork || t.favicon,sizes:'480x480'}]:[]});
    navigator.mediaSession.setActionHandler('play',()=>audio.play().catch(()=>{}));
    navigator.mediaSession.setActionHandler('pause',()=>audio.pause());
    navigator.mediaSession.setActionHandler('previoustrack',previous);
    navigator.mediaSession.setActionHandler('nexttrack',next);
  } catch {}
}
function playAt(i) {
  if (!state.queue.length) return;
  state.liveStation = null;
  state.index = (i + state.queue.length) % state.queue.length;
  const t = current();
  audio.src = '/api/music/stream/' + encodeURIComponent(t.id);
  audio.play().catch(() => { paintBar(); });
  paintBar(); mediaSession(t); renderRows(); renderQueue();
}
async function extendAutoplay() {
  if (!state.autoplay || !navigator.onLine) return false;
  const t = current();
  const query = state.station?.query || t?.genre || t?.artist || 'independent music';
  try {
    const params = new URLSearchParams({ q: query, offset: String(state.queue.length) });
    if (state.station?.mood) params.set('mood', state.station.mood);
    const response = await fetch('/api/music/search?' + params.toString());
    const data = await response.json();
    if (!response.ok) return false;
    const known = new Set(state.queue.map(x => x.id));
    let fresh = (data.results || []).filter(x => !known.has(x.id) && !prefs.disliked.includes(x.id));
    if (!fresh.length) {
      const fallback = await fetch('/api/music/trending');
      const trending = await fallback.json();
      if (fallback.ok) fresh = (trending.results || []).filter(x => !known.has(x.id) && !prefs.disliked.includes(x.id));
    }
    if (!fresh.length) return false;
    state.queue.push(...fresh);
    return true;
  } catch { return false; }
}
async function next() {
  if (state.liveStation) return;
  if (!state.queue.length) return;
  if (state.shuffle && state.queue.length > 1) {
    let i = state.index; while (i === state.index) i = Math.floor(Math.random() * state.queue.length);
    playAt(i); return;
  }
  if (state.index < state.queue.length - 1) { playAt(state.index + 1); return; }
  if (state.repeat) { playAt(0); return; }
  if (await extendAutoplay()) { playAt(state.index + 1); return; }
  audio.pause(); audio.currentTime = 0; paintBar();
}
function previous() {
  if (state.liveStation) return;
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  if (state.index > 0) playAt(state.index - 1);
}
function addToQueue(t) {
  if (!t?.id) return;
  if (!state.queue.length || state.index < 0) { state.queue = [t]; playAt(0); return; }
  if (!state.queue.some(x => x.id === t.id)) state.queue.push(t);
  renderQueue();
}
function playNext(t) {
  if (!t?.id) return;
  if (!state.queue.length || state.index < 0) { state.queue = [t]; playAt(0); return; }
  const existing = state.queue.findIndex(x => x.id === t.id);
  if (existing === state.index) return;
  if (existing >= 0) { state.queue.splice(existing, 1); if (existing < state.index) state.index--; }
  state.queue.splice(state.index + 1, 0, t);
  renderQueue();
}
audio.addEventListener('play',paintBar);
audio.addEventListener('pause',paintBar);
audio.addEventListener('ended',next);
audio.addEventListener('timeupdate',()=>{
  const seek=bar.querySelector('.music-bar-seek');
  if(seek && audio.duration && Number.isFinite(audio.duration)) seek.value=String(Math.round(audio.currentTime/audio.duration*1000));
});
bar.addEventListener('click',e=>{
  const b=e.target.closest('[data-music-action]'); if(!b)return;
  const actions = {
    toggle:()=>audio.paused?audio.play().catch(()=>{}):audio.pause(),
    next, prev:previous,
    shuffle:()=>{state.shuffle=!state.shuffle;b.classList.toggle('active',state.shuffle);b.setAttribute('aria-pressed',String(state.shuffle));},
    repeat:()=>{state.repeat=!state.repeat;b.classList.toggle('active',state.repeat);b.setAttribute('aria-pressed',String(state.repeat));},
    close:()=>{audio.pause();audio.removeAttribute('src');audio.load();state.queue=[];state.index=-1;state.liveStation=null;paintBar();renderQueue();}
  };
  (actions[b.dataset.musicAction] || (()=>{}))();
});
bar.querySelector('.music-bar-seek').addEventListener('input',e=>{if(audio.duration && Number.isFinite(audio.duration))audio.currentTime=audio.duration*(Number(e.target.value)/1000);});
function liked(id){return library.liked.some(x=>x.id===id);}
function toggleLike(t){prefs.thumbs[t.id]='up';savePrefs(prefs);library.liked=liked(t.id)?library.liked.filter(x=>x.id!==t.id):[t,...library.liked].slice(0,500);save(library);renderRows();renderLibraryIfVisible();}
function thumbDown(t) {
  if (!t) return;
  prefs.disliked = [...new Set([...prefs.disliked, t.id])].slice(-500);
  prefs.thumbs[t.id] = 'down'; savePrefs(prefs);
  next();
}
function addPlaylist(){const name=prompt('Playlist name');if(!name?.trim())return;library.playlists.push({id:crypto.randomUUID(),name:name.trim().slice(0,60),tracks:[]});save(library);renderLibraryIfVisible();}
function addToPlaylist(t){if(!library.playlists.length)addPlaylist();if(!library.playlists.length)return;const options=library.playlists.map((p,i)=>(i+1)+'. '+p.name).join('\n');const n=Number(prompt('Add to which playlist? Enter its number:\n'+options));const p=library.playlists[n-1];if(!p)return;if(!p.tracks.some(x=>x.id===t.id))p.tracks.push(t);save(library);renderLibraryIfVisible();}
function row(t,i){
 return '<article class="music-track"><img src="'+esc(t.artwork||'')+'" alt="" loading="lazy"><button class="music-track-main" data-play="'+i+'"><b>'+esc(t.title)+'</b><small>'+esc(t.artist)+' · '+fmt(t.duration)+'</small></button><button data-play-next="'+esc(t.id)+'" aria-label="Play next" title="Play next">⤴</button><button data-queue="'+esc(t.id)+'" aria-label="Add to queue" title="Add to queue">＋</button><button data-like="'+esc(t.id)+'" aria-label="Like">'+(liked(t.id)?'♥':'♡')+'</button><button data-add="'+esc(t.id)+'" aria-label="Add to playlist">▤</button></article>';
}
function bindRows(root,list) {
 if(!root)return;
 root.querySelectorAll('[data-play]').forEach(b=>b.addEventListener('click',()=>{state.queue=list.slice();state.index=-1;if(!location.hash.startsWith('#/radio'))state.station=null;playAt(Number(b.dataset.play));}));
 root.querySelectorAll('[data-play-next]').forEach(b=>b.addEventListener('click',()=>{const t=list.find(x=>x.id===b.dataset.playNext);if(t)playNext(t);}));
 root.querySelectorAll('[data-queue]').forEach(b=>b.addEventListener('click',()=>{const t=list.find(x=>x.id===b.dataset.queue);if(t)addToQueue(t);}));
 root.querySelectorAll('[data-like]').forEach(b=>b.addEventListener('click',()=>{const t=list.find(x=>x.id===b.dataset.like);if(t)toggleLike(t);}));
 root.querySelectorAll('[data-dislike]').forEach(b=>b.addEventListener('click',()=>{const t=list.find(x=>x.id===b.dataset.dislike);if(t)thumbDown(t);}));
 root.querySelectorAll('[data-add]').forEach(b=>b.addEventListener('click',()=>{const t=list.find(x=>x.id===b.dataset.add);if(t)addToPlaylist(t);}));
}
function renderRows(){
 const root=document.getElementById('music-results'); if(!root)return;
 root.innerHTML=state.tracks.length?state.tracks.map(row).join(''):'<div class="notice">No tracks found. Try another search.</div>';
 bindRows(root,state.tracks);
}
function renderQueue(){
 const root=document.getElementById('music-queue'); if(!root)return;
 root.innerHTML='<div class="row-heading"><h2>Up next</h2><button class="ghost" id="music-clear-queue">Clear queue</button></div>' +
 (state.queue.length?state.queue.map((t,i)=>'<div class="music-queue-item '+(i===state.index?'playing':'')+'"><button data-queue-play="'+i+'">'+(i===state.index?'♫':'▶')+' '+esc(t.title)+'</button><small>'+esc(t.artist)+'</small><button data-queue-remove="'+i+'" aria-label="Remove from queue">×</button></div>').join(''):'<p class="music-muted">Your queue is empty.</p>');
 root.querySelector('#music-clear-queue')?.addEventListener('click',()=>{const t=current();state.queue=t?[t]:[];state.index=t?0:-1;renderQueue();});
 root.querySelectorAll('[data-queue-play]').forEach(b=>b.addEventListener('click',()=>playAt(Number(b.dataset.queuePlay))));
 root.querySelectorAll('[data-queue-remove]').forEach(b=>b.addEventListener('click',()=>{const i=Number(b.dataset.queueRemove);state.queue.splice(i,1);if(i<state.index)state.index--;else if(i===state.index){if(state.queue.length)playAt(Math.min(i,state.queue.length-1));else{state.index=-1;audio.pause();paintBar();}}renderQueue();}));
}
function renderLibraryIfVisible(){if(!document.getElementById('music-library')?.hidden)renderLibrary();}
function renderLibrary(){
 state.tracks=library.liked.slice();
 const root=document.getElementById('music-library');if(!root)return;
 root.innerHTML='<section class="music-library-section"><h2>Liked songs</h2>'+(library.liked.length?library.liked.map(row).join(''):'<p class="music-muted">Your liked tracks will appear here.</p>')+'</section><section class="music-library-section"><div class="row-heading"><h2>Your playlists</h2><button class="secondary" id="music-new-playlist">＋ New playlist</button></div>'+(library.playlists.map(p=>'<div class="music-playlist"><b>'+esc(p.name)+'</b><small>'+p.tracks.length+' tracks</small><button data-open-playlist="'+p.id+'">Open</button><button data-delete-playlist="'+p.id+'">Delete</button></div>').join('')||'<p class="music-muted">Create a playlist to collect tracks.</p>')+'</section>';
 root.querySelector('#music-new-playlist')?.addEventListener('click',addPlaylist);
 root.querySelectorAll('[data-delete-playlist]').forEach(b=>b.addEventListener('click',()=>{library.playlists=library.playlists.filter(p=>p.id!==b.dataset.deletePlaylist);save(library);renderLibrary();}));
 root.querySelectorAll('[data-open-playlist]').forEach(b=>b.addEventListener('click',()=>{
   const p=library.playlists.find(x=>x.id===b.dataset.openPlaylist);if(!p)return;
   state.tracks=p.tracks;root.innerHTML='<button class="ghost" id="music-back-library">← Your library</button><h2>'+esc(p.name)+'</h2>'+(p.tracks.length?p.tracks.map(row).join(''):'<p class="music-muted">This playlist is empty.</p>');
   root.querySelector('#music-back-library').addEventListener('click',renderLibrary);bindRows(root,state.tracks);
 }));
 bindRows(root,state.tracks);
}
async function load(path){
 const root=document.getElementById('music-results');if(root)root.innerHTML='<div class="loading compact"><i></i>Loading music…</div>';
 try{const r=await fetch(path);const d=await r.json();if(!r.ok)throw new Error(d.message||'Music catalogue unavailable');state.tracks=(d.results||[]).filter(t=>!prefs.disliked.includes(t.id));renderRows();}
 catch(e){if(root)root.innerHTML='<div class="notice error"><strong>Music unavailable</strong><span>'+esc(e.message)+'</span><span>Try again later. The movie and other services are unaffected.</span></div>';}
}
function subnav(active){return '<div class="audio-subnav"><a class="'+(active==='music'?'active':'')+'" href="#/music">Music</a><a class="'+(active==='radio'?'active':'')+'" href="#/radio">Radio</a><a class="'+(active==='podcast'?'active':'')+'" href="#/podcast">News podcast</a></div>';}
export async function musicPage(){
 if(speechSupported())window.speechSynthesis.cancel();podcastPlaying=false;
 app.innerHTML=subnav('music')+'<section class="music-heading"><span class="eyebrow">Free Heart Music</span><h1>Find your sound.</h1><p>Search independent music, build playlists, and keep the sound going. Tracks stream from Audius; availability depends on the artist and provider.</p><form id="music-search" class="music-search"><input id="music-query" type="search" maxlength="100" placeholder="Search songs, artists…" autocomplete="off"><button type="submit">Search</button></form><div class="music-tabs"><button data-tab="discover" class="active">Discover</button><button data-tab="library">Your library</button><button data-tab="queue">Up next</button></div></section><section id="music-library" hidden></section><section id="music-results" class="music-results" aria-live="polite"></section><section id="music-queue" class="music-queue" hidden></section>';
 document.getElementById('music-search').addEventListener('submit',e=>{e.preventDefault();const q=document.getElementById('music-query').value.trim();if(q)load('/api/music/search?q='+encodeURIComponent(q));});
 document.querySelectorAll('.music-tabs [data-tab]').forEach(b=>b.addEventListener('click',()=>{state.tab=b.dataset.tab;document.querySelectorAll('.music-tabs button').forEach(x=>x.classList.toggle('active',x===b));const lib=state.tab==='library',queue=state.tab==='queue';document.getElementById('music-library').hidden=!lib;document.getElementById('music-search').hidden=lib||queue;document.getElementById('music-results').hidden=lib||queue;document.getElementById('music-queue').hidden=!queue;if(lib)renderLibrary();if(queue)renderQueue();}));
 await load('/api/music/trending');
}
const MOODS = [
 {name:'Feel Good',tag:'bright, feel good pop and dance',query:'feel good pop dance',mood:'Upbeat',desc:'Sunshine, hooks, and good energy.'},
 {name:'Late Night',tag:'late night r&b and soul',query:'late night rnb soul',mood:'Cool',desc:'Smooth R&B, soul, and after-hours sounds.'},
 {name:'Energy Boost',tag:'high energy dance and electronic',query:'high energy dance electronic',mood:'Energizing',desc:'Fast beats for the next level.'},
 {name:'Focus Mode',tag:'instrumental chill focus',query:'instrumental chill focus',mood:'Peaceful',desc:'Low-distraction sounds for deep work.'},
 {name:'Heartbreak',tag:'slow emotional soul',query:'sad soul heartbreak',mood:'Melancholy',desc:'For the songs that understand.'},
 {name:'Afrobeats',tag:'afrobeats amapiano',query:'afrobeats amapiano',mood:'Upbeat',desc:'Afrobeats, amapiano, and fresh rhythms.'},
 {name:'Hip-Hop',tag:'hip hop rap',query:'hip hop rap',mood:'Gritty',desc:'Bars, beats, and new voices.'},
 {name:'Throwbacks',tag:'classic hits old school',query:'classic hits old school',mood:'Sentimental',desc:'The songs that take you back.'}
];
function announceStation(station){
 if(!('speechSynthesis' in window)||!('SpeechSynthesisUtterance' in window))return;
 try{window.speechSynthesis.cancel();const voice=new SpeechSynthesisUtterance('This is Free Heart Radio. You are tuned in to '+station.name+'. Get comfortable. Here are some great sounds picked for your mood.');voice.rate=1.02;voice.volume=.88;window.speechSynthesis.speak(voice);}catch{}
}
async function startMoodStation(station){
 const root=document.getElementById('radio-track-results');
 if(root)root.innerHTML='<div class="loading compact"><i></i>Finding your station…</div>';
 state.station=station;
 try{
  const params=new URLSearchParams({q:station.query});if(station.mood)params.set('mood',station.mood);const r=await fetch('/api/music/search?'+params.toString());const d=await r.json();if(!r.ok)throw new Error(d.message||'Station unavailable');
  const tracks=(d.results||[]).filter(t=>!prefs.disliked.includes(t.id));
  if(!tracks.length)throw new Error('No tracks were returned for this station yet.');
  state.queue=tracks;state.index=-1;state.liveStation=null;state.autoplay=true;playAt(0);announceStation(station);
  if(root)root.innerHTML='<div class="radio-onair"><span class="radio-live-dot"></span><b>ON AIR · '+esc(station.name)+'</b><p>'+esc(station.desc)+'</p><small>Thumbs up or down tracks to shape this station. Autoplay keeps discovering similar music.</small></div>'+tracks.slice(0,12).map(row).join('');
  if(root)bindRows(root,tracks);
  document.getElementById('radio-now')?.scrollIntoView({behavior:'smooth',block:'nearest'});
 }catch(e){if(root)root.innerHTML='<div class="notice error">'+esc(e.message)+'</div>';}
}
export async function radioPage(){
 if(speechSupported())window.speechSynthesis.cancel();podcastPlaying=false;
 app.innerHTML=subnav('radio')+'<section class="radio-hero"><span class="eyebrow">Free Heart Radio Network</span><h1>Pick a vibe.<br><em>We’ll keep it playing.</em></h1><p>Welcome to Free Heart Radio. Choose a mood, genre, or live station. Your station learns from your likes, dislikes, and skips.</p><div class="radio-mood-grid">'+MOODS.map((m,i)=>'<button class="radio-mood" data-mood="'+i+'"><span>0'+(i+1)+'</span><b>'+esc(m.name)+'</b><small>'+esc(m.desc)+'</small><i>▶</i></button>').join('')+'</div></section><section class="radio-live-directory"><div class="row-heading"><h2>Live internet stations</h2><span>Community radio directory</span></div><form id="radio-station-search" class="music-search"><input id="radio-station-query" maxlength="80" placeholder="Find live radio by name or genre"><button>Find stations</button></form><div id="radio-stations" class="radio-stations"></div></section><section id="radio-now" class="radio-now"><div class="row-heading"><h2>Now playing on your station</h2><span>Free Heart Radio</span></div><div id="radio-track-results" class="music-results"><p class="music-muted">Choose a mood station to start listening.</p></div></section>';
 document.querySelectorAll('[data-mood]').forEach(b=>b.addEventListener('click',()=>startMoodStation(MOODS[Number(b.dataset.mood)])));
 document.getElementById('radio-station-search').addEventListener('submit',async e=>{
  e.preventDefault();const q=document.getElementById('radio-station-query').value.trim();if(!q)return;
  const root=document.getElementById('radio-stations');root.innerHTML='<div class="loading compact"><i></i>Searching live stations…</div>';
  try{const r=await fetch('/api/radio/stations?q='+encodeURIComponent(q));const d=await r.json();if(!r.ok)throw new Error(d.message||'Radio directory unavailable');
   root.innerHTML=(d.stations||[]).map(s=>'<article class="radio-station"><img src="'+esc(s.favicon||'')+'" alt=""><span><b>'+esc(s.name)+'</b><small>'+esc([s.country,s.language,s.tags,s.codec,s.bitrate?s.bitrate+' kbps':''].filter(Boolean).join(' · '))+'</small></span><button data-live-station="'+esc(s.stationuuid)+'">Listen</button></article>').join('')||'<p class="music-muted">No stations found.</p>';
   root.querySelectorAll('[data-live-station]').forEach(b=>b.addEventListener('click',async()=>{try{const x=await fetch('/api/radio/stations/'+encodeURIComponent(b.dataset.liveStation)+'/play');const item=await x.json();if(!x.ok)throw new Error(item.message||'Station could not be opened');playLiveStation(item.station);}catch(err){root.insertAdjacentHTML('afterbegin','<div class="notice error">'+esc(err.message)+'</div>');}}));
  }catch(err){root.innerHTML='<div class="notice error">'+esc(err.message)+'</div>';}
 });
}
function playLiveStation(s){
 state.queue=[];state.index=-1;state.station={name:s.name,query:''};state.liveStation={name:s.name,title:s.name,artist:s.country||'Live radio',favicon:s.favicon};
 audio.src=s.streamUrl;audio.play().catch(()=>{});paintBar();mediaSession(state.liveStation);
 const root=document.getElementById('radio-track-results');if(root)root.innerHTML='<div class="radio-onair"><span class="radio-live-dot"></span><b>LIVE · '+esc(s.name)+'</b><p>'+esc(s.country||'Internet radio')+' · '+esc(s.codec||'Stream')+'</p></div>';
}
let podcastItems=[];
let podcastFeed=[];
let podcastSeen=new Set();
let podcastPending=[];
let podcastIndex=0;
let podcastTimer=null;
let podcastAuto=false;
let podcastVoice=null;
let podcastPlaying=false;
function speechSupported(){return 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;}
function speakCurrent(){
 const item=podcastItems[podcastIndex];if(!item||!speechSupported())return;
 const verification=item.verification==='official'?'from an official source':item.verification==='corroborated'?'corroborated by multiple publishers':'reported by '+item.source+' and not yet independently corroborated';
 const script=item.title+'. '+(item.summary||'No additional summary was supplied by the publisher.')+' '+verification+'. Published '+new Date(item.publishedAt).toLocaleString()+'.';
 const u=new SpeechSynthesisUtterance(script);u.rate=1.02;u.pitch=1;u.volume=1;if(podcastVoice)u.voice=podcastVoice;
 u.onend=()=>{if(!podcastPlaying)return;podcastIndex++;if(podcastIndex<podcastItems.length){speakCurrent();return;}if(podcastPending.length){podcastItems=podcastPending.splice(0);podcastIndex=0;speakCurrent();return;}podcastPlaying=false;paintPodcastStatus('Briefing finished. Refresh for the latest reports.');};
 u.onerror=()=>{podcastPlaying=false;paintPodcastStatus('Speech playback stopped. Try another voice.');};
 window.speechSynthesis.speak(u);paintPodcastStatus('Speaking story '+(podcastIndex+1)+' of '+podcastItems.length+': '+item.title);
}
function paintPodcastStatus(text){const n=document.getElementById('podcast-status');if(n)n.textContent=text;}
async function refreshPodcast({announce=false}={}){
 const root=document.getElementById('podcast-news');if(root&&!announce)root.innerHTML='<div class="loading compact"><i></i>Checking trusted news feeds…</div>';
 try{
  const r=await fetch('/api/audio/news?category=all');const d=await r.json();if(!r.ok)throw new Error(d.message||'News feeds unavailable');
  const fresh=d.items||[];const firstLoad=podcastSeen.size===0;const added=fresh.filter(x=>!podcastSeen.has(x.id));for(const item of fresh)podcastSeen.add(item.id);podcastFeed=fresh;
  if(root)root.innerHTML='<div class="podcast-update-line">Last checked '+esc(new Date(d.updatedAt).toLocaleString())+' · '+esc(d.sources||'Configured RSS sources')+'</div>'+fresh.map((x,i)=>'<article class="podcast-story"><span class="eyebrow">'+esc(x.category)+' · '+esc(x.verification||'reported')+'</span><b>'+esc(x.title)+'</b><p>'+esc(x.summary||'No summary supplied.')+'</p><small>'+esc(x.source)+' · '+esc(new Date(x.publishedAt).toLocaleString())+'</small><a href="/news/item/'+encodeURIComponent(x.id)+'" target="_blank" rel="noopener">Read source links ↗</a></article>').join('')||'<p class="music-muted">No news items are available right now.</p>';
  if(announce&&podcastAuto&&!firstLoad&&added.length){if(podcastPlaying)podcastPending.push(...added);else{podcastItems=added;podcastIndex=0;podcastPlaying=true;window.speechSynthesis?.cancel();speakCurrent();}}
  paintPodcastStatus('Ready · '+fresh.length+' stories checked.');return d;
 }catch(e){if(root)root.innerHTML='<div class="notice error">'+esc(e.message)+'</div>';paintPodcastStatus('News update unavailable.');return null;}
}
export async function podcastPage(){
 podcastAuto=false;
 audio.pause();
 if(podcastTimer){clearInterval(podcastTimer);podcastTimer=null;}
 app.innerHTML=subnav('podcast')+'<section class="podcast-hero"><span class="eyebrow">Free Heart Audio Desk</span><h1>The world, <em>in your ears.</em></h1><p>Free Heart Newsroom turns fresh, attributed reports into a spoken briefing. Every story keeps its publisher, timestamp, and verification status.</p><div class="podcast-controls"><button class="primary" id="podcast-play">▶ Play briefing</button><button class="secondary" id="podcast-stop">Stop voice</button><label><input type="checkbox" id="podcast-auto"> Auto-read new reports</label><select id="podcast-voice" aria-label="Narrator voice"><option value="">Default device voice</option></select></div><p id="podcast-status" class="podcast-status">Checking news feeds…</p><p class="podcast-disclaimer">Updates are checked periodically, not second-by-second. Spoken playback uses your device’s built-in text-to-speech voice; background playback depends on browser and Android power settings.</p></section><section id="podcast-news" class="podcast-news"></section>';
 if(!speechSupported()){document.getElementById('podcast-status').textContent='This browser does not expose speech synthesis. You can still read the sourced briefing below.';document.getElementById('podcast-play').disabled=true;}
 const voiceSelect=document.getElementById('podcast-voice');
 function loadVoices(){if(!speechSupported())return;const voices=window.speechSynthesis.getVoices();voiceSelect.innerHTML='<option value="">Default device voice</option>'+voices.map((v,i)=>'<option value="'+i+'">'+esc(v.name)+' · '+esc(v.lang)+'</option>').join('');}
 if(speechSupported()){loadVoices();window.speechSynthesis.onvoiceschanged=loadVoices;}
 voiceSelect.addEventListener('change',()=>{const voices=window.speechSynthesis.getVoices();podcastVoice=voiceSelect.value===''?null:voices[Number(voiceSelect.value)]||null;});
 document.getElementById('podcast-play').addEventListener('click',()=>{if(!speechSupported()||!podcastFeed.length)return;window.speechSynthesis.cancel();podcastItems=podcastFeed.slice();podcastPending=[];podcastIndex=0;podcastPlaying=true;speakCurrent();});
 document.getElementById('podcast-stop').addEventListener('click',()=>{podcastPlaying=false;if(speechSupported())window.speechSynthesis.cancel();paintPodcastStatus('Voice stopped.');});
 document.getElementById('podcast-auto').addEventListener('change',e=>{podcastAuto=e.target.checked;if(podcastTimer)clearInterval(podcastTimer);podcastTimer=podcastAuto?setInterval(()=>{if(location.hash.includes('/podcast'))refreshPodcast({announce:true});else{clearInterval(podcastTimer);podcastTimer=null;podcastAuto=false;}},60000):null;});
 await refreshPodcast();
}
