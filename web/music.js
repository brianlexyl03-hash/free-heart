import { chooseRadioStation, createMusicBackup, emptyMusicLibrary, emptyRadioPreferences, mergeMusicBackup, normalizeMusicLibrary, normalizeRadioPreferences, parseMusicBackup, rankMusicTracks, shuffleRadioTracks } from './music-library.mjs';

const app = document.getElementById('app');
const KEY = 'free.music.library.v2';
const PREF_KEY = 'free.radio.preferences.v1';
const state = { tracks: [], queue: [], index: -1, tab: 'discover', query: '', loading: false, shuffle: false, repeat: false, autoplay: true, station: null, liveStation: null };
let musicSearchSequence = 0;
let moodRequestSequence = 0;
let stationSearchSequence = 0;
let stationPlaySequence = 0;
let autoplayExtendInFlight = false;
const RECENT_STATIONS_KEY = 'free.radio.recentStations.v1';
function readRecentStations() {
  try {
    const values = JSON.parse(localStorage.getItem(RECENT_STATIONS_KEY) || '[]');
    return Array.isArray(values) ? values.filter(id => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)).slice(-50) : [];
  } catch { return []; }
}
let recentStations = readRecentStations();
function rememberStation(id) {
  if (!id) return;
  recentStations = [...recentStations.filter(value => value !== id), id].slice(-50);
  try { localStorage.setItem(RECENT_STATIONS_KEY, JSON.stringify(recentStations)); } catch {}
}
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = (n) => { n = Math.max(0, Number(n) || 0); return Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0'); };
const read = () => { try { return normalizeMusicLibrary(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { return emptyMusicLibrary(); } };
const save = (data) => { try { localStorage.setItem(KEY, JSON.stringify(normalizeMusicLibrary(data))); return true; } catch { storageNotice('This browser could not save your music library. Free up storage or export a backup.'); return false; } };
const readPrefs = () => { try { return normalizeRadioPreferences(JSON.parse(localStorage.getItem(PREF_KEY) || 'null')); } catch { return emptyRadioPreferences(); } };
const savePrefs = (v) => { try { localStorage.setItem(PREF_KEY, JSON.stringify(normalizeRadioPreferences(v))); return true; } catch { storageNotice('This browser could not save station feedback. Export a backup before clearing browser data.'); return false; } };
let library = read();
let prefs = readPrefs();
let audio = document.getElementById('free-music-audio');
if (!audio) { audio = document.createElement('audio'); audio.id = 'free-music-audio'; audio.preload = 'none'; audio.crossOrigin = 'anonymous'; audio.setAttribute('playsinline',''); document.body.appendChild(audio); }
let bar = document.getElementById('free-music-bar');
if (!bar) {
  bar = document.createElement('aside'); bar.id = 'free-music-bar'; bar.className = 'music-player-bar'; bar.hidden = true;
  bar.innerHTML = '<img class="music-bar-art" alt=""><div class="music-bar-meta"><b class="music-bar-title"></b><small class="music-bar-artist"></small><input class="music-bar-seek" type="range" min="0" max="1000" value="0" aria-label="Seek"><small class="music-bar-status" role="status" hidden></small></div><button data-music-action="shuffle" aria-label="Toggle shuffle">⤨</button><button data-music-action="prev" aria-label="Previous">|◀</button><button data-music-action="toggle" aria-label="Play or pause">▶</button><button data-music-action="next" aria-label="Next">▶|</button><button data-music-action="repeat" aria-label="Toggle repeat">↻</button><button data-music-action="close" aria-label="Close player">×</button>';
  document.body.appendChild(bar);
}
const current = () => state.queue[state.index] || null;
function paintBar() {
  const t = current() || state.liveStation;
  bar.hidden = !t;
  if (!t) return;
  const live=Boolean(state.liveStation);
  bar.querySelector('.music-bar-art').src = t.artwork || t.favicon || '';
  bar.querySelector('.music-bar-title').textContent = t.title || t.name || 'Live radio';
  bar.querySelector('.music-bar-artist').textContent = t.artist || t.country || t.name || 'Free Heart Radio';
  bar.querySelector('[data-music-action="toggle"]').textContent = audio.paused ? '▶' : 'Ⅱ';
  bar.querySelector('.music-bar-seek').hidden = live;
  for(const action of ['shuffle','prev','next','repeat'])bar.querySelector('[data-music-action="'+action+'"]').hidden=live;
  bar.querySelector('[data-music-action="shuffle"]').setAttribute('aria-pressed',String(state.shuffle));
  bar.querySelector('[data-music-action="repeat"]').setAttribute('aria-pressed',String(state.repeat));
  bar.querySelector('[data-music-action="shuffle"]').classList.toggle('active',state.shuffle);
  bar.querySelector('[data-music-action="repeat"]').classList.toggle('active',state.repeat);
}
function playerStatus(message = '') {
  const status = bar.querySelector('.music-bar-status');
  if (!status) return;
  status.textContent = message;
  status.hidden = !message;
}
function storageNotice(message) {
  const status = ['music-storage-status','music-page-status','radio-feedback-status'].map(id=>document.getElementById(id)).find(node=>node&&!node.closest('[hidden]'));
  if (status) { status.textContent = message; status.hidden = false; }
  else if (!bar.hidden) playerStatus(message);
}
function playAudio() {
  playerStatus('');
  return audio.play().catch((error) => {
    playerStatus(error?.name === 'NotAllowedError'
      ? 'Tap Play once to start audio; your browser needs a user gesture first.'
      : 'This stream did not start. Try again or skip ahead—the catalogue occasionally ghosts us.');
    paintBar();
  });
}
function mediaSession(t) {
  if (!('mediaSession' in navigator) || !t) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({title:t.title || t.name,artist:t.artist || t.country || 'Free Heart',album:state.station?.name || 'Free Heart',artwork:(t.artwork || t.favicon)?[{src:t.artwork || t.favicon,sizes:'480x480'}]:[]});
    navigator.mediaSession.setActionHandler('play',playAudio);
    navigator.mediaSession.setActionHandler('pause',()=>audio.pause());
    navigator.mediaSession.setActionHandler('previoustrack',previous);
    navigator.mediaSession.setActionHandler('nexttrack',next);
  } catch {}
}
function playAt(i, { autoplay = true } = {}) {
  if (!state.queue.length) return;
  state.liveStation = null;
  state.index = (i + state.queue.length) % state.queue.length;
  const t = current();
  audio.src = '/api/music/stream/' + encodeURIComponent(t.id);
  if (autoplay) playAudio();
  paintBar(); mediaSession(t); renderRows(); renderQueue();
}
async function extendAutoplay() {
  if (!state.autoplay || !navigator.onLine || autoplayExtendInFlight) return false;
  autoplayExtendInFlight = true;
  const sourceQueue = state.queue;
  const sourceStation = state.station;
  const sourceIndex = state.index;
  const sourceTrack = current()?.id;
  const stillCurrent = () => state.queue === sourceQueue && state.station === sourceStation && state.index === sourceIndex && current()?.id === sourceTrack;
  const t = current();
  const query = state.station?.query || t?.genre || t?.artist || 'independent music';
  try {
    const params = new URLSearchParams({ q: query, offset: String(state.queue.length) });
    if (state.station?.mood) params.set('mood', state.station.mood);
    const response = await fetch('/api/music/search?' + params.toString());
    const data = await response.json();
    if (!response.ok || !stillCurrent()) return false;
    const known = new Set(state.queue.map(x => x.id));
    let fresh = rankForTaste((data.results || []).filter(x => !known.has(x.id) && !prefs.disliked.includes(x.id) && !prefs.skipped.includes(x.id)));
    if (state.station?.mood) fresh = shuffleRadioTracks(fresh);
    if (!fresh.length) {
      const fallback = await fetch('/api/music/trending');
      const trending = await fallback.json();
      if (fallback.ok && stillCurrent()) {
        fresh = rankForTaste((trending.results || []).filter(x => !known.has(x.id) && !prefs.disliked.includes(x.id) && !prefs.skipped.includes(x.id)));
        if (state.station?.mood) fresh = shuffleRadioTracks(fresh);
      }
    }
    if (!fresh.length || !stillCurrent()) return false;
    state.queue.push(...fresh);
    return true;
  } catch { return false; }
  finally { autoplayExtendInFlight = false; }
}
function rankForTaste(tracks) {
  return rankMusicTracks(tracks, library.liked);
}
function randomizedMoodQueue(tracks) {
  const ranked = rankForTaste(tracks);
  if (!ranked.length) return [];
  const firstWindow = Math.min(5, ranked.length);
  const first = ranked.splice(Math.floor(Math.random() * firstWindow), 1)[0];
  return [first, ...shuffleRadioTracks(ranked)];
}
async function next({ userInitiated = true } = {}) {
  if (state.liveStation) return;
  if (!state.queue.length) return;
  let skipStorageFailed = false;
  if (userInitiated && state.station && current()?.id) {
    prefs.skipped = [...prefs.skipped.filter(id => id !== current().id), current().id].slice(-1000);
    skipStorageFailed = !savePrefs(prefs);
  }
  const playAfterSkip = (index) => { playAt(index); if (skipStorageFailed) playerStatus('Skipped for now, but browser storage failed; this vote may not survive a reload.'); };
  if (state.shuffle && state.queue.length > 1) {
    const choices=state.queue.map((track,index)=>index).filter(index=>index!==state.index&&!prefs.disliked.includes(state.queue[index].id)&&!prefs.skipped.includes(state.queue[index].id));
    if(choices.length){playAfterSkip(choices[Math.floor(Math.random()*choices.length)]);return;}
  }
  const nextIndex=state.queue.findIndex((track,index)=>index>state.index&&!prefs.disliked.includes(track.id)&&!prefs.skipped.includes(track.id));
  if (nextIndex>=0) { playAfterSkip(nextIndex); return; }
  if (state.repeat) {
    const repeatIndex=state.queue.findIndex(track=>!prefs.disliked.includes(track.id)&&!prefs.skipped.includes(track.id));
    if(repeatIndex>=0){playAfterSkip(repeatIndex);return;}
  }
  const queueAtEnd=state.queue,indexAtEnd=state.index,stationAtEnd=state.station,trackAtEnd=current()?.id;
  const extended=await extendAutoplay();
  if(queueAtEnd!==state.queue||indexAtEnd!==state.index||stationAtEnd!==state.station||trackAtEnd!==current()?.id)return;
  if (extended) { playAfterSkip(indexAtEnd + 1); return; }
  if (autoplayExtendInFlight) return;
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
audio.addEventListener('play',()=>{playerStatus('');paintBar();});
audio.addEventListener('playing',()=>{if(state.liveStation?.stationuuid)rememberStation(state.liveStation.stationuuid);});
audio.addEventListener('pause',paintBar);
audio.addEventListener('ended',()=>{
 next({userInitiated:false});
});
audio.addEventListener('error',()=>playerStatus(state.liveStation
  ? 'That station stopped answering. Try another stream; community directory entries can go stale.'
  : 'This track did not start. Try again or skip ahead—Audius availability can change.'));
audio.addEventListener('timeupdate',()=>{
  const seek=bar.querySelector('.music-bar-seek');
  if(seek && audio.duration && Number.isFinite(audio.duration)) seek.value=String(Math.round(audio.currentTime/audio.duration*1000));
});
bar.addEventListener('click',e=>{
  const b=e.target.closest('[data-music-action]'); if(!b)return;
  const actions = {
    toggle:()=>audio.paused?playAudio():audio.pause(),
    next, prev:previous,
    shuffle:()=>{state.shuffle=!state.shuffle;b.classList.toggle('active',state.shuffle);b.setAttribute('aria-pressed',String(state.shuffle));},
    repeat:()=>{state.repeat=!state.repeat;b.classList.toggle('active',state.repeat);b.setAttribute('aria-pressed',String(state.repeat));},
    close:()=>{audio.pause();audio.removeAttribute('src');audio.load();state.queue=[];state.index=-1;state.liveStation=null;paintBar();renderQueue();}
  };
  (actions[b.dataset.musicAction] || (()=>{}))();
});
bar.querySelector('.music-bar-seek').addEventListener('input',e=>{if(audio.duration && Number.isFinite(audio.duration))audio.currentTime=audio.duration*(Number(e.target.value)/1000);});
function liked(id){return library.liked.some(x=>x.id===id);}
function toggleLike(t){
 const removing=liked(t.id);
 library.liked=removing?library.liked.filter(x=>x.id!==t.id):[t,...library.liked].slice(0,500);
 if(removing){if(prefs.thumbs[t.id]==='up')delete prefs.thumbs[t.id];}
 else{prefs.thumbs[t.id]='up';prefs.disliked=prefs.disliked.filter(id=>id!==t.id);prefs.skipped=prefs.skipped.filter(id=>id!==t.id);}
 savePrefs(prefs);save(library);renderRows();renderLibraryIfVisible();
}
function thumbDown(t) {
  if (!t) return;
  const wasPlaying=current()?.id===t.id;
  const queueIndex=state.queue.findIndex(track=>track.id===t.id);
  if(queueIndex>=0&&!wasPlaying){state.queue.splice(queueIndex,1);if(queueIndex<state.index)state.index--;renderQueue();}
  prefs.disliked = [...new Set([...prefs.disliked, t.id])].slice(-500);
  prefs.thumbs[t.id] = 'down';const preferencesSaved=savePrefs(prefs);
  library.liked=library.liked.filter(x=>x.id!==t.id);const librarySaved=save(library);
  document.querySelectorAll('[data-dislike]').forEach(b=>{if(b.dataset.dislike===t.id){b.classList.add('active');b.setAttribute('aria-pressed','true');}});
  document.querySelectorAll('[data-like]').forEach(b=>{if(b.dataset.like===t.id){b.textContent='♡';b.classList.remove('active');b.setAttribute('aria-pressed','false');}});
  const feedback=document.getElementById('radio-feedback-status');if(feedback)feedback.textContent=preferencesSaved&&librarySaved?(wasPlaying?'Noted. We’ll steer away from this one on this browser.':'Removed from this station’s queue; we’ll steer away from it in future picks.'):'Noted for this session, but browser storage failed; your vote may not survive a reload.';
  renderLibraryIfVisible();if(wasPlaying)next({userInitiated:false});
}
function addPlaylist(){const name=prompt('Playlist name');if(!name?.trim())return;library.playlists.push({id:crypto.randomUUID(),name:name.trim().slice(0,60),tracks:[]});save(library);renderLibraryIfVisible();}
function addToPlaylist(t){if(!library.playlists.length)addPlaylist();if(!library.playlists.length)return;const options=library.playlists.map((p,i)=>(i+1)+'. '+p.name).join('\n');const n=Number(prompt('Add to which playlist? Enter its number:\n'+options));const p=library.playlists[n-1];if(!p)return;if(!p.tracks.some(x=>x.id===t.id))p.tracks.push(t);save(library);renderLibraryIfVisible();}
function row(t,i,radioFeedback=false){
 radioFeedback=radioFeedback===true;
	 return '<article class="music-track"><img src="'+esc(t.artwork||'')+'" alt="" loading="lazy"><button class="music-track-main" data-play="'+i+'"><b>'+esc(t.title)+'</b><small>'+esc(t.artist)+' · '+fmt(t.duration)+'</small></button><button data-play-next="'+esc(t.id)+'" aria-label="Play next" title="Play next">⤴</button><button data-queue="'+esc(t.id)+'" aria-label="Add to queue" title="Add to queue">＋</button><button data-like="'+esc(t.id)+'" aria-label="Like" aria-pressed="'+liked(t.id)+'" class="'+(liked(t.id)?'active':'')+'">'+(liked(t.id)?'♥':'♡')+'</button>'+(radioFeedback?'<button data-dislike="'+esc(t.id)+'" aria-label="Not for me" title="Not for me" aria-pressed="'+(prefs.thumbs[t.id]==='down')+'" class="'+(prefs.thumbs[t.id]==='down'?'active':'')+'">−</button>':'')+'<button data-add="'+esc(t.id)+'" aria-label="Add to playlist">▤</button></article>';
}
function bindRows(root,list) {
 if(!root)return;
 root.querySelectorAll('[data-play]').forEach(b=>b.addEventListener('click',()=>{state.queue=list.slice();state.index=-1;if(!location.hash.startsWith('#/radio'))state.station=null;playAt(Number(b.dataset.play));}));
 root.querySelectorAll('[data-play-next]').forEach(b=>b.addEventListener('click',()=>{const t=list.find(x=>x.id===b.dataset.playNext);if(t)playNext(t);}));
 root.querySelectorAll('[data-queue]').forEach(b=>b.addEventListener('click',()=>{const t=list.find(x=>x.id===b.dataset.queue);if(t)addToQueue(t);}));
 root.querySelectorAll('[data-like]').forEach(b=>b.addEventListener('click',()=>{const t=list.find(x=>x.id===b.dataset.like);if(t){toggleLike(t);b.classList.toggle('active',liked(t.id));b.setAttribute('aria-pressed',String(liked(t.id)));}}));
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
 root.innerHTML='<section class="music-backup-tools"><div><h2>Take your library with you</h2><p class="music-muted">Backups include liked songs, playlists, and station feedback. Import merges; it never replaces your local collection.</p><p id="music-storage-status" class="music-storage-status" role="status" aria-live="polite">Manual transfer only—no account sync yet.</p></div><div class="music-backup-actions"><button class="secondary" id="music-export-backup">Download backup</button><button class="secondary" id="music-import-backup">Import backup</button><input id="music-backup-file" type="file" accept="application/json,.json" hidden></div></section><section class="music-library-section"><h2>Liked songs</h2>'+(library.liked.length?library.liked.map(row).join(''):'<p class="music-muted">Your liked tracks will appear here.</p>')+'</section><section class="music-library-section"><div class="row-heading"><h2>Your playlists</h2><button class="secondary" id="music-new-playlist">＋ New playlist</button></div>'+(library.playlists.map(p=>'<div class="music-playlist"><b>'+esc(p.name)+'</b><small>'+p.tracks.length+' tracks</small><button data-open-playlist="'+esc(p.id)+'">Open</button><button data-delete-playlist="'+esc(p.id)+'">Delete</button></div>').join('')||'<p class="music-muted">Create a playlist to collect tracks.</p>')+'</section>';
 root.querySelector('#music-export-backup')?.addEventListener('click',()=>{
   try{
     const backup=createMusicBackup(library,prefs);
     const blob=new Blob([JSON.stringify(backup,null,2)],{type:'application/json'});
     if(blob.size>2*1024*1024)throw new Error('This library is too large for one backup file. Remove some saved tracks or playlist items, then try again.');
     const url=URL.createObjectURL(blob);const link=document.createElement('a');
     link.href=url;link.download='free-heart-music-'+new Date().toISOString().slice(0,10)+'.json';document.body.appendChild(link);link.click();link.remove();
     setTimeout(()=>URL.revokeObjectURL(url),1000);
     root.querySelector('#music-storage-status').textContent='Backup downloaded. Import it on another device for a one-time transfer; this is not automatic sync.';
   }catch(error){root.querySelector('#music-storage-status').textContent=error.message||'Could not create the backup.';}
 });
 const backupInput=root.querySelector('#music-backup-file');
 root.querySelector('#music-import-backup')?.addEventListener('click',()=>backupInput?.click());
 backupInput?.addEventListener('change',async()=>{
   const file=backupInput.files?.[0];if(!file)return;
   const status=root.querySelector('#music-storage-status');
   if(file.size>2*1024*1024){status.textContent='That backup is too large. Choose a file under 2 MB.';backupInput.value='';return;}
   try{
     const backup=parseMusicBackup(await file.text());
     const merged=mergeMusicBackup(library,prefs,backup);
     library=merged.library;prefs=merged.preferences;
     const librarySaved=save(library);const preferencesSaved=savePrefs(prefs);
     renderLibrary();
   const result=document.getElementById('music-storage-status');
   if(result)result.textContent=librarySaved&&preferencesSaved?'Backup merged. Your original library was kept; move this file manually to other devices.':'Backup loaded, but this browser could not save all changes. Export a copy before leaving this page.';
   }catch(error){status.textContent=error.message||'Could not import that backup.';}
   finally{backupInput.value='';}
 });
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
 const request=++musicSearchSequence;
 const root=document.getElementById('music-results');if(root)root.innerHTML='<div class="loading compact"><i></i>Loading music…</div>';
 try{const r=await fetch(path);const d=await r.json();if(!r.ok)throw new Error(d.message||'Music catalogue unavailable');if(request!==musicSearchSequence)return;state.tracks=(d.results||[]).filter(t=>!prefs.disliked.includes(t.id));renderRows();}
 catch(e){if(request===musicSearchSequence&&root)root.innerHTML='<div class="notice error"><strong>Music unavailable</strong><span>'+esc(e.message)+'</span><span>Try again later. The movie and other services are unaffected.</span></div>';}
}
function subnav(active){return '<div class="audio-subnav"><a class="'+(active==='music'?'active':'')+'" href="#/music">Music</a><a class="'+(active==='radio'?'active':'')+'" href="#/radio">Radio</a><a class="'+(active==='podcast'?'active':'')+'" href="#/podcast">News podcast</a></div>';}
export async function musicPage(){
		 if(speechSupported())window.speechSynthesis.cancel();podcastPlaying=false;
 app.innerHTML=subnav('music')+'<section class="music-heading"><span class="eyebrow">Free Heart Music</span><h1>Find your sound.</h1><p>Search independent music, build playlists, and keep the sound going. Tracks stream from Audius; availability depends on the artist and provider.</p><form id="music-search" class="music-search"><input id="music-query" type="search" maxlength="100" placeholder="Search songs, artists…" autocomplete="off"><button type="submit">Search</button></form><div class="music-tabs"><button data-tab="discover" class="active">Discover</button><button data-tab="library">Your library</button><button data-tab="queue">Up next</button></div><p id="music-page-status" class="music-storage-status" role="status" aria-live="polite" hidden></p></section><section id="music-library" hidden></section><section id="music-results" class="music-results" aria-live="polite"></section><section id="music-queue" class="music-queue" hidden></section>';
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
async function startMoodStation(station){
		 const request=++moodRequestSequence;
		 stationPlaySequence++;
	 const root=document.getElementById('radio-track-results');
 if(root)root.innerHTML='<div class="loading compact"><i></i>Finding your station…</div>';
 try{
  const params=new URLSearchParams({q:station.query});if(station.mood)params.set('mood',station.mood);const r=await fetch('/api/music/search?'+params.toString());const d=await r.json();if(!r.ok)throw new Error(d.message||'Station unavailable');
  if(request!==moodRequestSequence||!location.hash.includes('/radio'))return;
	  const tracks=randomizedMoodQueue((d.results||[]).filter(t=>!prefs.disliked.includes(t.id)&&!prefs.skipped.includes(t.id)));
	  if(!tracks.length)throw new Error('No tracks were returned for this station yet.');
	  state.queue=tracks;state.index=-1;state.liveStation=null;state.station=station;state.autoplay=true;state.shuffle=true;playAt(0);
	  if(root)root.innerHTML='<div class="radio-onair"><span class="radio-live-dot"></span><b>MOOD RADIO · '+esc(station.name)+'</b><p>'+esc(station.desc)+'</p><small>Tracks shuffle into a fresh order each time. Likes, “not for me,” and skip-ahead steer later picks on this browser.</small><small id="radio-feedback-status" role="status" aria-live="polite"></small></div>'+tracks.slice(0,12).map((t,i)=>row(t,i,true)).join('');
  if(root)bindRows(root,tracks);
  document.getElementById('radio-now')?.scrollIntoView({behavior:'smooth',block:'nearest'});
 }catch(e){if(request===moodRequestSequence&&root)root.innerHTML='<div class="notice error">'+esc(e.message)+' The station desk will try again when you pick another mood.</div>';}
}
export async function radioPage(){
		 moodRequestSequence++;stationPlaySequence++;stationSearchSequence++;
		 if(speechSupported())window.speechSynthesis.cancel();podcastPlaying=false;
	 app.innerHTML=subnav('radio')+
	  '<section class="radio-hero"><span class="eyebrow">Free Heart Radio Network</span><h1>Pick a vibe.<br><em>Or let the dial misbehave.</em></h1><p>Choose independent music by mood, or tune in to live stations from around the world. No fake DJ, no robot reading headlines—just music and broadcasters who are actually on air.</p><div class="radio-mood-grid">'+MOODS.map((m,i)=>'<button class="radio-mood" data-mood="'+i+'"><span>0'+(i+1)+'</span><b>'+esc(m.name)+'</b><small>'+esc(m.desc)+'</small><i>▶</i></button>').join('')+'</div></section>'+
	  '<section class="radio-live-directory"><div class="row-heading"><h2>Turn the world dial</h2><span>Live stations · many countries and languages</span></div><div class="radio-world-spin"><button class="primary" id="radio-world-spin">Surprise me anywhere</button><span>Random HTTPS streams currently marked healthy at 128 kbps or better. Recently heard stations are skipped on this browser; streams can still go off-air.</span></div><form id="radio-station-search" class="music-search"><input id="radio-station-query" maxlength="80" placeholder="Or find a station by name or genre"><button>Find stations</button></form><div id="radio-stations" class="radio-stations" role="status" aria-live="polite"></div><small class="music-muted">Stations come from the community-maintained Radio Browser directory. The station owns its stream; its availability can change.</small></section>'+
	  '<section id="radio-now" class="radio-now"><div class="row-heading"><h2>Now playing</h2><span>Free Heart · your dial, your call</span></div><div id="radio-track-results" class="music-results"><p class="music-muted">Choose a mood station or spin the world dial. The studio has deliberately hired no imaginary DJ.</p></div></section>';
	 document.querySelectorAll('[data-mood]').forEach(b=>b.addEventListener('click',()=>startMoodStation(MOODS[Number(b.dataset.mood)])));
	 const stationRoot=document.getElementById('radio-stations');
	 stationRoot.addEventListener('click',e=>{const button=e.target.closest('[data-live-station]');if(button)openLiveStation(button.dataset.liveStation,stationRoot);});
	 document.getElementById('radio-world-spin').addEventListener('click',()=>discoverWorldStation(stationRoot));
	 document.getElementById('radio-station-search').addEventListener('submit',async e=>{
	  e.preventDefault();const q=document.getElementById('radio-station-query').value.trim();if(!q)return;
	  const request=++stationSearchSequence;stationPlaySequence++;moodRequestSequence++;
	  stationRoot.innerHTML='<div class="loading compact"><i></i>Searching live stations…</div>';
	  try{const response=await fetch('/api/radio/stations?q='+encodeURIComponent(q));const data=await response.json();if(!response.ok)throw new Error(data.message||'Radio directory unavailable');if(request!==stationSearchSequence)return;
	   stationRoot.innerHTML=renderStationCards(data.stations||[])||'<p class="music-muted">No stations found. Try a different country, language, or genre.</p>';
	  }catch(error){if(request===stationSearchSequence)stationRoot.innerHTML='<div class="notice error">'+esc(error.message)+'</div>';}
	 });
}
function renderStationCards(stations){
	 return stations.map(station=>'<article class="radio-station"><img src="'+esc(station.favicon||'')+'" alt=""><span><b>'+esc(station.name)+'</b><small>'+esc([station.country,station.language,station.tags,station.codec,station.bitrate?station.bitrate+' kbps':''].filter(Boolean).join(' · '))+'</small></span><button data-live-station="'+esc(station.stationuuid)+'">Listen</button></article>').join('');
}
async function openLiveStation(id,root,request=++stationPlaySequence){
	 moodRequestSequence++;
	 try{
	  const response=await fetch('/api/radio/stations/'+encodeURIComponent(id)+'/play');
	  const data=await response.json();
	  if(!response.ok)throw new Error(data.message||'Station could not be opened');
	  if(request!==stationPlaySequence||!location.hash.includes('/radio'))return;
	  playLiveStation(data.station);
	 }catch(error){
	  if(request===stationPlaySequence&&location.hash.includes('/radio'))root.insertAdjacentHTML('afterbegin','<div class="notice error">'+esc(error.message)+'</div>');
	 }
}
async function discoverWorldStation(root){
	 const button=document.getElementById('radio-world-spin');
	 const request=++stationPlaySequence;moodRequestSequence++;stationSearchSequence++;
	 if(button){button.disabled=true;button.textContent='Finding a new corner of the dial…';}
	 root.innerHTML='<div class="loading compact"><i></i>Checking random, recently healthy HTTPS streams around the world…</div>';
	 try{
	  const response=await fetch('/api/radio/surprise');
	  const data=await response.json();
	  if(!response.ok)throw new Error(data.message||'World radio is unavailable');
	  if(request!==stationPlaySequence||!location.hash.includes('/radio'))return;
		  const stations=Array.isArray(data.stations)?data.stations:[];
		  const station=chooseRadioStation(stations,recentStations);
		  if(!station)throw new Error('No suitable stations came back this time. Give the dial another spin.');
	  root.innerHTML='<p class="music-muted">Dial landed on '+esc(station.country||'somewhere on Earth')+' · '+esc(station.language||'language not listed')+'. Trying the stream…</p>';
	  await openLiveStation(station.stationuuid,root,request);
	 }catch(error){
	  if(request===stationPlaySequence&&location.hash.includes('/radio'))root.innerHTML='<div class="notice error">'+esc(error.message)+'</div>';
	 }finally{
	  if(button?.isConnected){button.disabled=false;button.textContent='Spin again';}
	 }
}
function playLiveStation(s){
		 moodRequestSequence++;
		 state.queue=[];state.index=-1;state.station={name:s.name,query:''};state.liveStation={name:s.name,title:s.name,artist:s.country||'Live radio',favicon:s.favicon};
		 state.liveStation.stationuuid=s.stationuuid;audio.src=s.streamUrl;playAudio();paintBar();mediaSession(state.liveStation);
		 const root=document.getElementById('radio-track-results');if(root)root.innerHTML='<div class="radio-onair"><span class="radio-live-dot"></span><b>LIVE · '+esc(s.name)+'</b><p>'+esc(s.country||'Internet radio')+' · '+esc(s.language||'language not listed')+' · '+esc(s.codec||'Stream')+(s.bitrate?' · '+esc(s.bitrate)+' kbps':'')+'</p>'+(s.homepage?'<a href="'+esc(s.homepage)+'" target="_blank" rel="noopener noreferrer">Visit station’s site ↗</a>':'')+'<small>Live stream supplied by the station through Radio Browser. If it goes quiet, spin again—the internet is a big place.</small></div>';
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
let podcastRefreshInFlight=false;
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
 if(podcastRefreshInFlight)return null;
 podcastRefreshInFlight=true;
 const root=document.getElementById('podcast-news');if(root&&!announce)root.innerHTML='<div class="loading compact"><i></i>Checking trusted news feeds…</div>';
 try{
  const r=await fetch('/api/audio/news?category=all');const d=await r.json();if(!r.ok)throw new Error(d.message||'News feeds unavailable');
	  const fresh=d.items||[];const firstLoad=podcastSeen.size===0;const added=fresh.filter(x=>!podcastSeen.has(x.id));for(const item of fresh)podcastSeen.add(item.id);podcastFeed=fresh;
	  const activeRoot=document.getElementById('podcast-news');
	  if(activeRoot)activeRoot.innerHTML='<div class="podcast-update-line">Last checked '+esc(new Date(d.updatedAt).toLocaleString())+' · '+esc(d.sources||'Configured RSS sources')+'</div>'+fresh.map((x,i)=>'<article class="podcast-story"><span class="eyebrow">'+esc(x.category)+' · '+esc(x.verification||'reported')+'</span><b>'+esc(x.title)+'</b><p>'+esc(x.summary||'No summary supplied.')+'</p><small>'+esc(x.source)+' · '+esc(new Date(x.publishedAt).toLocaleString())+'</small><a href="/news/item/'+encodeURIComponent(x.id)+'" target="_blank" rel="noopener">Read source links ↗</a></article>').join('')||'<p class="music-muted">No news items are available right now.</p>';
  if(announce&&podcastAuto&&!firstLoad&&added.length){if(podcastPlaying)podcastPending.push(...added);else{podcastItems=added;podcastIndex=0;podcastPlaying=true;window.speechSynthesis?.cancel();speakCurrent();}}
  if(!podcastPlaying)paintPodcastStatus('Ready · '+fresh.length+' stories checked.'+(speechSupported()?'':' Speech synthesis is unavailable; read below.'));return d;
 }catch(e){
	  const activeRoot=document.getElementById('podcast-news');
	  if(activeRoot&&!podcastFeed.length)activeRoot.innerHTML='<div class="notice error">'+esc(e.message)+' The last bulletin could not be reached.</div>';
	  else if(activeRoot){const update=activeRoot.querySelector('.podcast-update-line');if(update)update.textContent='The latest check missed its cue; the stories below are from the previous successful refresh.';}
  if(!podcastPlaying)paintPodcastStatus((podcastFeed.length?'Update missed. Keeping the last briefing; we’ll try again next minute.':'News update unavailable.')+(speechSupported()?'':' Speech synthesis is unavailable; read below.'));return null;
 }finally{podcastRefreshInFlight=false;}
}
export async function podcastPage(){
		 if(speechSupported())window.speechSynthesis.cancel();podcastAuto=false;
 audio.pause();
 if(podcastTimer){clearInterval(podcastTimer);podcastTimer=null;}
 app.innerHTML=subnav('podcast')+'<section class="podcast-hero"><span class="eyebrow">Free Heart Audio Desk</span><h1>The world, <em>in your ears.</em></h1><p>Free Heart Newsroom turns fresh, attributed reports into a spoken briefing. Every story keeps its publisher, timestamp, and verification status.</p><div class="podcast-controls"><button class="primary" id="podcast-play">▶ Play briefing</button><button class="secondary" id="podcast-stop">Stop voice</button><label><input type="checkbox" id="podcast-auto"> Auto-read new reports</label><select id="podcast-voice" aria-label="Narrator voice"><option value="">Default device voice</option></select></div><p id="podcast-status" class="podcast-status">Checking news feeds…</p><p class="podcast-disclaimer">Updates are checked periodically, not second-by-second. Spoken playback uses your device’s built-in text-to-speech voice; background playback depends on browser and Android power settings.</p></section><section id="podcast-news" class="podcast-news"></section>';
 if(!speechSupported()){document.getElementById('podcast-status').textContent='This browser does not expose speech synthesis. You can still read the sourced briefing below.';document.getElementById('podcast-play').disabled=true;document.getElementById('podcast-auto').disabled=true;document.getElementById('podcast-voice').disabled=true;}
 const voiceSelect=document.getElementById('podcast-voice');
 function loadVoices(){if(!speechSupported())return;const voices=window.speechSynthesis.getVoices();voiceSelect.innerHTML='<option value="">Default device voice</option>'+voices.map((v,i)=>'<option value="'+i+'">'+esc(v.name)+' · '+esc(v.lang)+'</option>').join('');}
 if(speechSupported()){loadVoices();window.speechSynthesis.onvoiceschanged=loadVoices;}
 voiceSelect.addEventListener('change',()=>{const voices=window.speechSynthesis.getVoices();podcastVoice=voiceSelect.value===''?null:voices[Number(voiceSelect.value)]||null;});
 document.getElementById('podcast-play').addEventListener('click',()=>{if(!speechSupported()||!podcastFeed.length)return;window.speechSynthesis.cancel();podcastItems=podcastFeed.slice();podcastPending=[];podcastIndex=0;podcastPlaying=true;speakCurrent();});
 document.getElementById('podcast-stop').addEventListener('click',()=>{podcastPlaying=false;if(speechSupported())window.speechSynthesis.cancel();paintPodcastStatus('Voice stopped.');});
 document.getElementById('podcast-auto').addEventListener('change',e=>{podcastAuto=e.target.checked;if(podcastTimer)clearInterval(podcastTimer);podcastTimer=podcastAuto?setInterval(()=>{if(location.hash.includes('/podcast'))refreshPodcast({announce:true});else{clearInterval(podcastTimer);podcastTimer=null;podcastAuto=false;}},60000):null;});
 await refreshPodcast();
}
