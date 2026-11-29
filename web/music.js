const app = document.getElementById('app');
const KEY = 'free.music.library.v1';
const state = { tracks: [], queue: [], index: -1, tab: 'discover', query: '', loading: false };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = (n) => { n = Math.max(0, Number(n) || 0); return Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0'); };
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{"liked":[],"playlists":[]}'); } catch { return {liked:[],playlists:[]}; } };
const save = (data) => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {} };
let library = read();
let audio = document.getElementById('free-music-audio');
if (!audio) { audio = document.createElement('audio'); audio.id = 'free-music-audio'; audio.preload = 'none'; audio.crossOrigin = 'anonymous'; document.body.appendChild(audio); }
let bar = document.getElementById('free-music-bar');
if (!bar) { bar = document.createElement('aside'); bar.id = 'free-music-bar'; bar.className = 'music-player-bar'; bar.hidden = true; bar.innerHTML = '<img class="music-bar-art" alt=""><div class="music-bar-meta"><b class="music-bar-title"></b><small class="music-bar-artist"></small><input class="music-bar-seek" type="range" min="0" max="1000" value="0" aria-label="Seek"></div><button data-music-action="prev" aria-label="Previous">|◀</button><button data-music-action="toggle" aria-label="Play or pause">▶</button><button data-music-action="next" aria-label="Next">▶|</button><button data-music-action="close" aria-label="Close player">×</button>'; document.body.appendChild(bar); }
const current = () => state.queue[state.index] || null;
function paintBar() {
 const t=current(); bar.hidden=!t; if(!t)return;
 bar.querySelector('.music-bar-art').src=t.artwork||''; bar.querySelector('.music-bar-title').textContent=t.title; bar.querySelector('.music-bar-artist').textContent=t.artist;
 bar.querySelector('[data-music-action="toggle"]').textContent=audio.paused?'▶':'Ⅱ';
}
function mediaSession(t) {
 if (!('mediaSession' in navigator) || !t) return;
 try { navigator.mediaSession.metadata = new MediaMetadata({title:t.title,artist:t.artist,album:'Free Heart Music',artwork:t.artwork?[{src:t.artwork,sizes:'480x480',type:'image/jpeg'}]:[]});
 navigator.mediaSession.setActionHandler('play',()=>audio.play().catch(()=>{})); navigator.mediaSession.setActionHandler('pause',()=>audio.pause());
 navigator.mediaSession.setActionHandler('previoustrack',previous); navigator.mediaSession.setActionHandler('nexttrack',next);
 } catch {}
}
function playAt(i) {
 if (!state.queue.length) return;
 state.index=(i+state.queue.length)%state.queue.length;
 const t=current(); audio.src='/api/music/stream/'+encodeURIComponent(t.id); audio.play().catch(()=>{});
 paintBar(); mediaSession(t); renderRows();
}
function next(){ if(state.index<state.queue.length-1) playAt(state.index+1); else if(state.queue.length) playAt(0); }
function previous(){ if(audio.currentTime>3){audio.currentTime=0;return;} if(state.index>0)playAt(state.index-1); }
audio.addEventListener('play',paintBar); audio.addEventListener('pause',paintBar); audio.addEventListener('ended',next);
audio.addEventListener('timeupdate',()=>{const seek=bar.querySelector('.music-bar-seek');if(seek&&audio.duration)seek.value=String(Math.round(audio.currentTime/audio.duration*1000));});
bar.addEventListener('click',e=>{const b=e.target.closest('[data-music-action]');if(!b)return;({toggle:()=>audio.paused?audio.play().catch(()=>{}):audio.pause(),next,prev:previous,close:()=>{audio.pause();audio.removeAttribute('src');bar.hidden=true;}}[b.dataset.musicAction]||(()=>{}))();});
bar.querySelector('.music-bar-seek').addEventListener('input',e=>{if(audio.duration)audio.currentTime=audio.duration*(Number(e.target.value)/1000);});
function liked(id){return library.liked.some(x=>x.id===id);}
function toggleLike(t){library.liked=liked(t.id)?library.liked.filter(x=>x.id!==t.id):[t,...library.liked].slice(0,500);save(library);renderRows();}
function addPlaylist(){const name=prompt('Playlist name');if(!name?.trim())return;library.playlists.push({id:crypto.randomUUID(),name:name.trim().slice(0,60),tracks:[]});save(library);if(!document.getElementById('music-library')?.hidden)renderLibrary();}
function addToPlaylist(t){if(!library.playlists.length){addPlaylist();}if(!library.playlists.length)return;const options=library.playlists.map((p,i)=>i+1+'. '+p.name).join('\n');const n=Number(prompt('Add to which playlist? Enter its number:\n'+options));const p=library.playlists[n-1];if(!p)return;if(!p.tracks.some(x=>x.id===t.id))p.tracks.push(t);save(library);if(!document.getElementById('music-library')?.hidden)renderLibrary();}
function row(t,i){return '<article class="music-track"><img src="'+esc(t.artwork||'')+'" alt="" loading="lazy"><button class="music-track-main" data-play="'+i+'"><b>'+esc(t.title)+'</b><small>'+esc(t.artist)+' · '+fmt(t.duration)+'</small></button><button data-like="'+esc(t.id)+'" aria-label="Like">'+(liked(t.id)?'♥':'♡')+'</button><button data-add="'+esc(t.id)+'" aria-label="Add to playlist">＋</button></article>';}
function renderRows(){const root=document.getElementById('music-results');if(!root)return;const list=state.tracks;root.innerHTML=list.length?list.map(row).join(''):'<div class="notice">No tracks found. Try another search.</div>';root.querySelectorAll('[data-play]').forEach(b=>b.addEventListener('click',()=>{state.queue=list.slice();playAt(Number(b.dataset.play));}));root.querySelectorAll('[data-like]').forEach(b=>b.addEventListener('click',()=>{const t=list.find(x=>x.id===b.dataset.like);if(t)toggleLike(t);}));root.querySelectorAll('[data-add]').forEach(b=>b.addEventListener('click',()=>{const t=list.find(x=>x.id===b.dataset.add);if(t)addToPlaylist(t);}));}
async function load(path){state.loading=true;const root=document.getElementById('music-results');if(root)root.innerHTML='<div class="loading compact"><i></i>Loading music…</div>';try{const r=await fetch(path);const d=await r.json();if(!r.ok)throw new Error(d.message||'Music catalogue unavailable');state.tracks=d.results||[];renderRows();}catch(e){if(root)root.innerHTML='<div class="notice error"><strong>Music unavailable</strong><span>'+esc(e.message)+'</span><span>Try again later. The movie and other services are unaffected.</span></div>';}finally{state.loading=false;}}
function renderLibrary(){state.tracks=library.liked.slice();const root=document.getElementById('music-library');if(!root)return;root.innerHTML='<section class="music-library-section"><h2>Liked songs</h2>'+(library.liked.length?library.liked.map(row).join(''):'<p class="music-muted">Your liked tracks will appear here.</p>')+'</section><section class="music-library-section"><div class="row-heading"><h2>Your playlists</h2><button class="secondary" id="music-new-playlist">＋ New playlist</button></div>'+(library.playlists.map(p=>'<div class="music-playlist"><b>'+esc(p.name)+'</b><small>'+p.tracks.length+' tracks</small><button data-open-playlist="'+p.id+'">Open</button><button data-delete-playlist="'+p.id+'">Delete</button></div>').join('')||'<p class="music-muted">Create a playlist to collect tracks.</p>')+'</section>';
root.querySelector('#music-new-playlist')?.addEventListener('click',addPlaylist);
root.querySelectorAll('[data-delete-playlist]').forEach(b=>b.addEventListener('click',()=>{library.playlists=library.playlists.filter(p=>p.id!==b.dataset.deletePlaylist);save(library);renderLibrary();}));
root.querySelectorAll('[data-open-playlist]').forEach(b=>b.addEventListener('click',()=>{const p=library.playlists.find(x=>x.id===b.dataset.openPlaylist);if(!p)return;state.tracks=p.tracks;state.tab='playlist';root.innerHTML='<button class="ghost" id="music-back-library">← Your library</button><h2>'+esc(p.name)+'</h2>'+(p.tracks.length?p.tracks.map(row).join(''):'<p class="music-muted">This playlist is empty.</p>');root.querySelector('#music-back-library').addEventListener('click',renderLibrary);bindRows();}));
bindRows();}
function bindRows(){const roots=[document.getElementById('music-results'),document.getElementById('music-library')].filter(Boolean);roots.forEach(root=>{root.querySelectorAll('[data-play]').forEach(b=>b.addEventListener('click',()=>{state.queue=state.tracks.slice();playAt(Number(b.dataset.play));}));root.querySelectorAll('[data-like]').forEach(b=>b.addEventListener('click',()=>{const t=state.tracks.find(x=>x.id===b.dataset.like)||library.liked.find(x=>x.id===b.dataset.like);if(t)toggleLike(t);}));root.querySelectorAll('[data-add]').forEach(b=>b.addEventListener('click',()=>{const t=state.tracks.find(x=>x.id===b.dataset.add);if(t)addToPlaylist(t);}));});}
export async function musicPage(){app.innerHTML='<section class="music-heading"><span class="eyebrow">Free Heart Music</span><h1>Find your sound.</h1><p>Discover and stream independent music, save favourites and build playlists. Tracks are streamed from Audius; availability depends on the artist and provider.</p><form id="music-search" class="music-search"><input id="music-query" type="search" maxlength="100" placeholder="Search songs, artists…" autocomplete="off"><button type="submit">Search</button></form><div class="music-tabs"><button data-tab="discover" class="active">Discover</button><button data-tab="library">Your library</button></div></section><section id="music-library" hidden></section><section id="music-results" class="music-results" aria-live="polite"></section>';
const form=document.getElementById('music-search');form.addEventListener('submit',e=>{e.preventDefault();const q=document.getElementById('music-query').value.trim();if(q)load('/api/music/search?q='+encodeURIComponent(q));});
document.querySelectorAll('.music-tabs [data-tab]').forEach(b=>b.addEventListener('click',()=>{state.tab=b.dataset.tab;document.querySelectorAll('.music-tabs button').forEach(x=>x.classList.toggle('active',x===b));const lib=state.tab==='library';document.getElementById('music-library').hidden=!lib;document.getElementById('music-search').hidden=lib;document.getElementById('music-results').hidden=lib;if(lib)renderLibrary();else load('/api/music/trending');}));
document.getElementById('music-library').hidden=true;await load('/api/music/trending');}
