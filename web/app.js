import { mountPlayer } from './player.js';
import { mountClipEditor } from './clipper.js';
import { musicPage, radioPage, podcastPage } from './music.js';
import { ABR_CONFIG, networkProfile, capLadder, capQuality, newAbrState, updateEstimate, chooseNext, logLevelSwitched } from './abr.js';
import { info as matureInfo, confirmAccess, getMode, setMode, flag, unflag, markConfirmed } from './maturity.js';
const app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => n > 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${(n / 1e6).toFixed(1)} MB`;
const titleUrl = (id) => `/title/${encodeURIComponent(id)}`;
const TASTE_KEY = 'free.taste.v1';
const NOTICE_KEY = 'free.notice.v1';
const CONTINUE_KEY = 'free.continue.v1';
let activeShortsFeed = null;
let installPromptEvent = null;

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPromptEvent = event;
  document.querySelectorAll('[data-install-app]').forEach((button) => { button.hidden = false; });
});

async function installApp() {
  if (!installPromptEvent) return false;
  installPromptEvent.prompt();
  const choice = await installPromptEvent.userChoice.catch(() => ({ outcome: 'dismissed' }));
  installPromptEvent = null;
  document.querySelectorAll('[data-install-app]').forEach((button) => { button.hidden = true; });
  return choice.outcome === 'accepted';
}

async function shareFreeHeart() {
  const share = { title: 'free❤️‍🔥', text: 'Watch, save, and discover stories on free❤️‍🔥.', url: location.origin + '/' };
  try {
    if (navigator.share) { await navigator.share(share); return true; }
    await navigator.clipboard?.writeText(share.url);
    return true;
  } catch { return false; }
}

function tasteSeeds() {
  return JSON.parse(localStorage.getItem(TASTE_KEY) || '[]').filter(Boolean).slice(0, 4);
}

function rememberTaste(value) {
  const next = [String(value || '').trim(), ...tasteSeeds()].filter((v, i, a) => v && a.indexOf(v) === i).slice(0, 4);
  if (next.length) localStorage.setItem(TASTE_KEY, JSON.stringify(next));
}

function noticeState() {
  return JSON.parse(localStorage.getItem(NOTICE_KEY) || '{}');
}

function saveNoticeState(value) {
  localStorage.setItem(NOTICE_KEY, JSON.stringify(value));
}

function continueItems() {
  try { return JSON.parse(localStorage.getItem(CONTINUE_KEY) || '[]').filter((item) => item?.id).slice(0, 12); } catch { return []; }
}

function saveContinue(item) {
  try {
    const next = [item, ...continueItems().filter((old) => old.id !== item.id || (old.episode || '') !== (item.episode || ''))].slice(0, 12);
    localStorage.setItem(CONTINUE_KEY, JSON.stringify(next));
  } catch { /* private mode or storage quota */ }
}

function removeContinue(id, episode = '') {
  try { localStorage.setItem(CONTINUE_KEY, JSON.stringify(continueItems().filter((item) => item.id !== id || (item.episode || '') !== episode))); } catch { /* ignore */ }
}

function renderContinueRail(items) {
  if (!items.length) return '';
  const cards = items.map((item) => `<a class="continue-card" href="#/watch/${encodeURIComponent(item.id)}${item.episode ? `?ep=${encodeURIComponent(item.episode)}` : ''}"><span class="continue-poster">${item.poster ? `<img loading="lazy" src="${esc(item.poster)}" alt="">` : '<span class="poster-placeholder"></span>'}<i>▶</i></span><b>${esc(item.title)}</b><small>${esc(item.episodeLabel || 'Resume watching')}</small><span class="continue-progress"><i style="width:${Math.min(96, Math.max(4, Number(item.progress || 0)))}%"></i></span></a>`).join('');
  return `<section class="content-section home-rail continue-rail"><div class="row-heading"><h2>Continue watching</h2><button class="rail-clear ghost" id="clear-continue">Clear</button></div><div class="continue-row">${cards}</div></section>`;
}

function renderForYouRail(items) {
  const eligible = (items || []).filter((item) => !isShortItem(item)).slice(0, 6);
  return eligible.length ? `<section class="content-section home-rail for-you-rail"><div class="row-heading"><h2>Picked for you</h2><span>Based on your searches · stays on this device</span></div>${renderCards(eligible)}</section>` : '';
}

async function enableNotifications() {
  try {
    if (window.FreeHeartPush?.enablePush) {
      await window.FreeHeartPush.enablePush();
      localStorage.setItem('free.notifications', 'on');
      return true;
    }
    if (!('Notification' in window)) return false;
    const permission = await Notification.requestPermission();
    localStorage.setItem('free.notifications', permission === 'granted' ? 'on' : 'off');
    return permission === 'granted';
  } catch (error) {
    console.error('Push notification setup failed:', error);
    return false;
  }
}

function recommendationToast(item, prefix = 'Because you watched') {
  const toast = document.createElement('aside');
  toast.className = 'recommendation-toast';
  const target = item.id ? `<a href="${titleUrl(item.id)}">${esc(item.title)} <small>›</small></a>` : `<span>${esc(item.title)}</span>`;
  toast.innerHTML = `<span class="eyebrow">For you</span><b>${esc(prefix)}</b>${target}`;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 9000);
  if ('Notification' in window && Notification.permission === 'granted') {
    const n = new Notification('A new pick for you', { body: item.title, tag: `free-${item.id}` });
    n.onclick = () => { window.focus(); location.hash = titleUrl(item.id); n.close(); };
  }
}

async function maybeRecommend() {
  if (!navigator.onLine || !tasteSeeds().length) return;
  const hour = new Date().getHours();
  const slot = hour < 11 ? 'morning' : hour < 16 ? 'noon' : hour < 21 ? 'evening' : 'night';
  const day = new Date().toISOString().slice(0, 10);
  const state = noticeState();
  if (state.recommendation === `${day}:${slot}`) return;
  try {
    const data = await api('/api/recommendations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ seeds: tasteSeeds() }) });
    const item = data.results?.find((r) => !matureInfo(r).mature);
    if (!item) return;
    saveNoticeState({ ...state, recommendation: `${day}:${slot}` });
    recommendationToast(item);
  } catch { /* recommendations never interrupt playback */ }
}

async function checkUpstreamUpdate() {
  const day = new Date().toISOString().slice(0, 10);
  const state = noticeState();
  if (state.upstream === day) return;
  saveNoticeState({ ...state, upstream: day });
  try {
    const data = await api('/api/upstream-status');
    if (data.updateAvailable) {
      recommendationToast({ id: '', title: 'The media core has a new upstream release.' }, 'Owner update');
    }
  } catch { /* status checks are best effort */ }
}

const HTTP_TEXT = {
  401: 'This source needs a sign-in, so it cannot be opened right now.',
  402: 'The source is asking for payment or a subscription for this item (HTTP 402). Try another title or quality.',
  403: 'The source refused access (HTTP 403). Try another quality or try again later.',
  404: 'Not found. It may have been removed from the source.',
  408: 'The server took too long to answer. Try again.',
  410: 'This link expired. Go back and try again.',
  429: 'Too many requests. Wait a few seconds and try again.',
  500: 'The server hit a problem. Try again in a moment.',
  502: 'The server is waking up or the source is down (HTTP 502). Try again in a moment.',
  503: 'The server is waking up or busy (HTTP 503). Try again in a moment.',
  504: 'The server took too long to answer (HTTP 504). Try again.',
};
const PLATFORM_402 = 'HTTP 402 Payment Required came from the hosting service, not from the app. The account running free (Render or Vercel) is paused or over a plan limit. Open its dashboard, fix the billing or usage notice, then redeploy.';
const RETRY_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function httpMessage(status, serverMsg, fromPlatform) {
  if (fromPlatform && status === 402) return PLATFORM_402;
  if (serverMsg && !/^Request failed/i.test(serverMsg) && serverMsg !== 'Something went wrong') return serverMsg;
  return HTTP_TEXT[status] || (status >= 500 ? HTTP_TEXT[500] : `Request failed (HTTP ${status}).`);
}
// GET requests (and the idempotent resolve call) retry on network errors and 408/425/429/5xx; 4xx answers are final.
async function api(path, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const safe = method === 'GET' || path === '/api/resolve';
  const tries = safe ? 4 : 1;
  let last;
  for (let i = 0; i < tries; i += 1) {
    if (navigator.onLine === false) throw Object.assign(new Error('You are offline. Check your connection and try again.'), { code: 'offline' });
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 45000);
    try {
      const response = await fetch(path, { ...options, signal: options.signal || ac.signal });
      clearTimeout(timer);
      const text = await response.text();
      let body = {}; let json = true;
      try { body = text ? JSON.parse(text) : {}; } catch { json = false; }
      if (response.ok) return json ? body : {};
      const err = Object.assign(new Error(httpMessage(response.status, body.message, !json)), { code: body.error, status: response.status });
      if (!safe || !RETRY_STATUS.has(response.status) || i === tries - 1) throw err;
      last = err;
      const ra = Number(response.headers.get('retry-after'));
      await wait(ra > 0 && ra <= 10 ? ra * 1000 : 1200 * (i + 1));
    } catch (e) {
      clearTimeout(timer);
      if (e.status || (e.name === 'AbortError' && options.signal?.aborted)) throw e;
      last = Object.assign(new Error(e.name === 'AbortError' ? 'The server is taking too long to answer (it may be waking up). Try again.' : 'Could not reach the server. Check your connection and try again.'), { code: 'network' });
      if (i === tries - 1) throw last;
      await wait(1200 * (i + 1));
    }
  }
  throw last;
}

function errBox(error) {
  const message = /no current playable url|interstitial|promotional clip/i.test(String(error.message || ''))
    ? 'This episode source is being refreshed. Try another episode or press Play again in a moment.'
    : error.code === 'core_unavailable'
    ? 'Playback services are waking up. Try again in a moment.'
    : error.message || 'This source rejected the request. Choose another quality or try again later.';
  const title = error.status === 402 ? 'Payment required' : error.code === 'offline' ? 'You are offline' : 'Something went wrong';
  return `<div class="notice error"><strong>${title}</strong><span>${esc(message)}</span></div>`;
}

const resolveStream = (id, episode, resolution) => api('/api/resolve', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ id, episode: episode || undefined, resolution: resolution || undefined }),
});

function qualitySelect(resolutions = [], selected) {
  const ladder = [...new Set([1080, 720, 540, 480, 360, ...resolutions.map(Number)].filter((r) => r >= 144 && r <= 4320))].sort((a, b) => b - a);
  const labels = `<option value="auto" selected>Auto (network)</option>${ladder.map((r) => `<option value="${r}" ${Number(r) === Number(selected) ? 'selected' : ''}>${r >= 2160 ? '4K' : `${r}p`}</option>`).join('')}`;
  return `<label class="quality">Quality<select id="quality">${labels}</select></label>`;
}

const verifiedKey = (id, episode, quality) => `free.verified.${id}|${episode || ''}|${quality || 'auto'}`;
const verifiedFresh = (id, episode, quality) => {
  try { const v = JSON.parse(localStorage.getItem(verifiedKey(id, episode, quality)) || 'null'); return v && Date.now() - v.at < 10 * 60 * 1000 ? v : null; } catch { return null; }
};

function subtitleCode(label) {
  const value = String(label || '').toLowerCase();
  if (value.includes('english') || value === 'en') return 'en';
  if (value.includes('bangla') || value.includes('bengali')) return 'bn';
  if (value.includes('hindi')) return 'hi';
  if (value.includes('spanish')) return 'es';
  if (value.includes('arabic')) return 'ar';
  if (value.includes('french')) return 'fr';
  if (value.includes('german')) return 'de';
  return 'und';
}

function renderSponsoredCard(ad) {
  if (!ad?.enabled || !ad.url) return '';
  return `<a class="sponsored-search-card" data-campaign="${esc(ad.campaignId || 'campaign')}" href="${esc(ad.url)}" target="_blank" rel="sponsored noopener noreferrer"><span class="sponsored-search-label">${esc(ad.label || 'Sponsored')}</span>${ad.image ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(ad.image)}" alt="">` : ''}<span><strong>${esc(ad.title || 'Featured')}</strong>${ad.description ? `<small>${esc(ad.description)}</small>` : ''}<em>Open offer ↗</em></span></a>`;
}
function wireSponsoredTracking() {
  document.querySelectorAll('.sponsored-search-card:not([data-tracked])').forEach((card) => {
    card.dataset.tracked = '1';
    const campaignId = card.dataset.campaign;
    const send = (event) => {
      const body = JSON.stringify({ campaignId });
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon) navigator.sendBeacon(`/api/ads/${event}`, blob);
      else fetch(`/api/ads/${event}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
    };
    send('impression');
    card.addEventListener('click', () => send('click'), { once: true });
  });
}
function renderCards(items, heading = '', sponsor = null) {
  const all = items || [];
  const hideMode = getMode() === 'hide';
  const shown = hideMode ? all.filter((i) => !matureInfo(i).mature) : all;
  const hidden = all.length - shown.length;
  const note = hidden ? `<div class="notice subtle">${hidden} mature title${hidden > 1 ? 's are' : ' is'} hidden by your 18+ filter.</div>` : '';
  if (!shown.length) return `<div class="notice">${hidden ? '' : 'No titles found.'}</div>${note}`;
  const card = (item) => {
    const m = matureInfo(item);
    const source = itemSource(item);
    return `<a class="poster-card ${m.mature ? 'mature' : ''}" href="${titleUrl(item.id)}"><div class="poster-wrap">${item.poster ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(item.poster)}" alt="">` : '<div class="poster-placeholder"></div>'}${m.mature ? '<span class="age-tag">18+</span>' : ''}<span class="play-dot">▶</span></div><strong>${esc(item.title)}</strong><small>${esc(item.year || '')}${item.type ? ` · ${esc(item.type)}` : ''}${source ? ` · ${esc(source)}` : ''}</small></a>`;
  };
  const cards = shown.map((item, index) => `${sponsor && index > 0 && index % 8 === 0 ? renderSponsoredCard(sponsor) : ''}${card(item)}`).join('');
  return `${heading ? `<div class="row-heading"><h2>${esc(heading)}</h2><span>${shown.length} titles</span></div>` : ''}<div class="poster-row">${cards}</div>${note}`;
}
function isShortItem(item) { return Boolean(item?.isShort) || /^wefeedshort:/i.test(String(item?.id || '')) || String(item?.source || '').toLowerCase() === 'wefeed'; }
function itemSource(item) {
  const raw = String(item?.source || String(item?.id || '').split(':', 1)[0] || '').toLowerCase();
  if (!raw || raw === 'wefeed') return '';
  return raw.replace(/([a-z])([A-Z])/g, '$1 $2');
}
function renderShortCards(items, heading = 'WeFeed short dramas') {
  const shown = (items || []).filter((item) => getMode() !== 'hide' || !matureInfo(item).mature);
  if (!shown.length) return '';
  const cards = shown.map((item) => `<a class="short-drama-card search-short-card" href="${titleUrl(item.id)}"><span class="short-drama-poster">${item.poster ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(item.poster)}" alt="">` : '<span class="poster-placeholder"></span>'}<i>▶</i></span><b>${esc(item.title)}</b><small>${esc(item.year || '')} · WeFeed</small></a>`).join('');
  return `<section class="search-short-results"><div class="row-heading"><h2>${esc(heading)}</h2><span>${shown.length} vertical stories</span></div><div class="shorts-grid">${cards}</div><p class="search-source-note">WeFeed catalogue only · <a href="#/shorts">Open the vertical feed →</a></p></section>`;
}
function renderSearchMedia(items, query, sponsor = null) {
  const shorts = (items || []).filter(isShortItem);
  const movies = (items || []).filter((item) => !isShortItem(item) && String(item.type || '').toLowerCase() === 'movie');
  const series = (items || []).filter((item) => !isShortItem(item) && String(item.type || '').toLowerCase() !== 'movie');
  return `${movies.length ? renderCards(movies, `Movies for “${query}”`, sponsor) : ''}${series.length ? renderCards(series, `Series for “${query}”`) : ''}${renderShortCards(shorts)}`;
}
function renderUniversalResults(data, query) {
  const related = (data.related || []).map((term) => `<button class="related-search" data-query="${esc(term)}">${esc(term)} <span>⌕</span></button>`).join('');
  const news = (data.news || []).map((item) => `<a class="search-news-result" href="#/news/${encodeURIComponent(item.id)}">${item.image ? `<img loading="lazy" src="${esc(item.image)}" alt="">` : '<span class="search-news-placeholder"></span>'}<span><small>${esc(item.source || 'News')} · ${esc(newsDate(item.publishedAt))}</small><strong>${esc(item.title)}</strong><em>${esc(item.summary || '')}</em></span></a>`).join('');
  const web = (data.web || []).map((item) => `<a class="web-search-result" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer"><small>${esc(item.source)} · ${esc(item.kind)}</small><strong>${esc(item.title)}</strong><em>${esc(item.description)}</em><span>${esc(item.url)}</span></a>`).join('');
  return `<section class="universal-search"><div class="related-searches"><h3>Related searches</h3><div>${related}</div></div>${news ? `<div class="search-result-group"><div class="row-heading"><h2>Latest news about “${esc(query)}”</h2><span>${data.news.length} stories</span></div><div class="search-news-list">${news}</div></div>` : ''}<div class="search-result-group"><div class="row-heading"><h2>Web results</h2><span>Search shortcuts</span></div><div class="web-search-list">${web}</div></div></section>`;
}

async function home() {
  const continuation = continueItems();
  app.innerHTML = `<section class="hero"><div class="hero-copy"><span class="eyebrow">Your next obsession</span><h1>Watch something<br><em>unforgettable.</em></h1><p>Search movies, live news, people, and the web.</p><div class="search-shell"><span>⌕</span><input id="q" type="search" placeholder="Search Cristiano Ronaldo, Inception…" autocomplete="off"></div><div class="hero-actions"><button id="notify-me" class="ghost notify-button">⌁ Notify me of picks</button><button data-install-app class="ghost notify-button" ${installPromptEvent ? '' : 'hidden'}>＋ Install app</button><button id="share-free" class="ghost notify-button">↗ Share free</button></div><button id="mature-mode" class="ghost notify-button"></button></div></section>${renderContinueRail(continuation)}<section id="for-you" hidden></section><section id="results" class="content-section"><div class="row-heading"><h2>Find your next story</h2><span>Search movies, news, people, and the web</span></div><div class="notice">Start typing a person, headline, movie, or team.</div></section>`;
  const input = document.getElementById('q');
  const results = document.getElementById('results');
  document.getElementById('clear-continue')?.addEventListener('click', () => { localStorage.removeItem(CONTINUE_KEY); document.querySelector('.continue-rail')?.remove(); });
  document.getElementById('notify-me').onclick = async (event) => { event.currentTarget.textContent = (await enableNotifications()) ? '✓ Picks enabled' : 'Notifications blocked'; };
  document.querySelector('[data-install-app]')?.addEventListener('click', async (event) => { event.currentTarget.textContent = (await installApp()) ? '✓ Installed' : 'Install unavailable'; });
  document.getElementById('share-free').onclick = async (event) => { event.currentTarget.textContent = (await shareFreeHeart()) ? '✓ Link ready' : 'Share cancelled'; setTimeout(() => { event.currentTarget.textContent = '↗ Share free'; }, 2200); };
  let timer;
  let searchPage = 1;
  let searchItems = [];
  let searchData = null;
  let searchRequest = 0;
  let searchAd = null;
  const wireRelated = () => document.querySelectorAll('.related-search').forEach((button) => { button.onclick = () => { input.value = button.dataset.query || ''; search(); }; });
  api('/api/ads/search').then((ad) => {
    if (!ad?.enabled) return;
    searchAd = ad;
    if (searchItems.length) {
      const hadMore = Boolean(document.getElementById('load-more'));
      const query = input.value.trim();
      results.innerHTML = (searchData ? renderUniversalResults(searchData, query) : '') + renderSearchMedia(searchItems, query, searchAd) + (hadMore ? '<div class="search-more" style="display:flex;justify-content:center;padding:20px"><button id="load-more" class="ghost notify-button">Load more results</button></div>' : '');
      wireSponsoredTracking();
      wireRelated();
    }
    document.getElementById('load-more')?.addEventListener('click', () => search({ more: true }));
  }).catch(() => {});
  async function search({ more = false } = {}) {
    const query = input.value.trim();
    const requestId = ++searchRequest;
    if (!query) {
      searchPage = 1; searchItems = []; searchData = null;
      results.innerHTML = '<div class="row-heading"><h2>Find your next story</h2><span>Search to explore</span></div><div class="notice">Start typing a title above.</div>';
      return;
    }
    const page = more ? searchPage + 1 : 1;
    if (!more) {
      searchPage = 1; searchItems = [];
      results.innerHTML = '<div class="loading"><i></i><span>Finding your next watch…</span></div>';
    } else {
      const button = document.getElementById('load-more');
      if (button) { button.disabled = true; button.textContent = 'Loading…'; }
    }
    try {
      rememberTaste(query);
      const data = await api(`/api/search?q=${encodeURIComponent(query)}&page=${page}`);
      if (requestId !== searchRequest || input.value.trim() !== query) return;
      searchData = data;
      const incoming = Array.isArray(data.results) ? data.results : [];
      const previousCount = searchItems.length;
      const seen = new Set(searchItems.map((item) => item.id));
      for (const item of incoming) if (!seen.has(item.id)) { searchItems.push(item); seen.add(item.id); }
      searchPage = page;
      const moreButton = data.hasMore && searchItems.length > previousCount ? '<div class="search-more" style="display:flex;justify-content:center;padding:20px"><button id="load-more" class="ghost notify-button">Load more results</button></div>' : '';
      results.innerHTML = renderUniversalResults(data, query) + renderSearchMedia(searchItems, query, searchAd) + moreButton;
      wireSponsoredTracking();
      document.getElementById('load-more')?.addEventListener('click', () => search({ more: true }));
      wireRelated();
    } catch (error) {
      if (requestId !== searchRequest) return;
      if (more) {
        const button = document.getElementById('load-more');
        if (button) { button.disabled = false; button.textContent = 'Retry loading more'; }
      } else results.innerHTML = errBox(error);
    }
  }
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 350); });
  const modeBtn = document.getElementById('mature-mode');
  const paintMode = () => { modeBtn.textContent = getMode() === 'hide' ? '🔞 18+ titles: hidden' : '🔞 18+ titles: labelled'; };
  paintMode();
  modeBtn.onclick = () => { setMode(getMode() === 'hide' ? 'label' : 'hide'); paintMode(); if (input.value.trim()) search(); };
  input.focus();
  if (tasteSeeds().length) {
    api('/api/recommendations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ seeds: tasteSeeds() }) }).then((data) => {
      const rail = document.getElementById('for-you');
      if (!rail || !Array.isArray(data.results)) return;
      rail.hidden = false;
      rail.innerHTML = renderForYouRail(data.results) + renderShortCards(data.shortResults || [], 'WeFeed picks for you');
    }).catch(() => {});
  }
  maybeRecommend();
  checkUpstreamUpdate();
}

function newsDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value || '') : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
function newsAd(ad) {
  if (!ad?.enabled || !ad.url) return '';
  return `<aside class="news-ad-slot" aria-label="Advertisement"><span>ADVERTISEMENT</span><a href="${esc(ad.url)}" target="_blank" rel="sponsored noopener noreferrer"><b>${esc(ad.title || 'Featured')}</b><small>${esc(ad.description || '')}</small><em>${esc(ad.label || 'From free-heart')} ↗</em></a></aside>`;
}
async function newsPage(articleId = '') {
  app.innerHTML = '<section class="news-article"><div class="loading"><i></i><span>Loading live news…</span></div></section>';
  try {
    const [data, ad] = await Promise.all([api('/api/football-news?feed=football'), api('/api/ads/search').catch(() => null)]);
    const items = Array.isArray(data.items) ? data.items : [];
    const item = articleId ? items.find((entry) => String(entry.id) === articleId) : null;
    if (articleId && !item) throw new Error('That story is no longer in the live news window. Return to the latest headlines.');
    if (item) {
      app.innerHTML = `<article class="news-article">${newsAd(ad)}<span class="eyebrow">Football · ${esc(item.verification || 'reported')}</span><h1>${esc(item.title)}</h1>${item.image ? `<figure><img src="${esc(item.image)}" alt="${esc(item.title)}" loading="eager"><figcaption>Image supplied by ${esc(item.source || data.source || 'the source feed')}.</figcaption></figure>` : ''}<p class="news-byline"><b>${esc(item.source || data.source || 'News source')}</b> · ${esc(newsDate(item.publishedAt))}</p><p class="news-lead"><strong>${esc(item.summary || 'Read the original report for the latest details.')}</strong></p><p>This is a concise, source-linked news brief. The original publisher may update its report as more information becomes available.</p><p><a class="news-back" href="#/news">← Latest live news</a> · <a class="news-back" href="${esc(item.link || '#')}" target="_blank" rel="nofollow noopener noreferrer">Read original report ↗</a></p></article>`;
      return;
    }
    app.innerHTML = `<section class="news-article news-page">${newsAd(ad)}<span class="eyebrow">Fast, attributed news</span><h1>Latest football news</h1><p class="news-lead">Live headlines collected from permitted feeds, refreshed by the server and linked back to the original reporting.</p><p class="news-updated">Last refreshed ${esc(data.updatedAt ? new Date(data.updatedAt).toLocaleString() : 'just now')}</p><div class="news-grid">${items.map((entry) => `<a class="news-card" href="#/news/${encodeURIComponent(entry.id)}">${entry.image ? `<img loading="lazy" src="${esc(entry.image)}" alt="">` : '<div class="news-card-placeholder"></div>'}<span><small>${esc(entry.source || data.source || 'News')} · ${esc(newsDate(entry.publishedAt))}</small><strong>${esc(entry.title)}</strong><em>${esc(entry.summary || '')}</em></span></a>`).join('') || '<div class="notice">Live news is unavailable right now. Try again shortly.</div>'}</div></section>`;
  } catch (error) {
    app.innerHTML = `<section class="news-article"><div class="notice error"><strong>Live news unavailable</strong><p>${esc(error?.message || 'Try again shortly.')}</p><a class="news-back" href="#/news">Try again</a></div></section>`;
  }
}

let activePlayer = null;
let watchTimer = null;
let promoGate = null;
const PROMO_URL = 'https://www.instagram.com/try_it_nah/';
const stopPlayer = () => {
  if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
  if (activePlayer) { activePlayer.destroy(); activePlayer = null; }
};

function showPromoGate(reason = 'download') {
  if (promoGate) return promoGate;
  promoGate = new Promise((resolve) => {
    let left = 10;
    const layer = document.createElement('div');
    layer.className = 'promo-gate';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.innerHTML = `<div class="promo-card"><div class="promo-visual" aria-hidden="true"><span class="promo-orbit promo-orbit-a"></span><span class="promo-orbit promo-orbit-b"></span><span class="promo-core">f</span><i class="promo-spark promo-spark-a"></i><i class="promo-spark promo-spark-b"></i><i class="promo-spark promo-spark-c"></i></div><span class="eyebrow">${reason === 'watch' ? 'Thanks for watching' : 'Before your download'}</span><h2>Follow the story behind free</h2><p>Visit <b>@try_it_nah</b> on Instagram for updates, new drops, and creator news.</p><a class="promo-follow" href="${PROMO_URL}" target="_blank" rel="noopener noreferrer">Open Instagram ↗</a><div class="promo-count" aria-live="polite">Your video continues in <b>10</b>s</div><button class="primary promo-continue" disabled>Continue</button></div>`;
    document.body.appendChild(layer);
    const count = layer.querySelector('.promo-count b');
    const button = layer.querySelector('.promo-continue');
    const finish = () => { clearInterval(timer); layer.remove(); promoGate = null; resolve(true); };
    const timer = setInterval(() => {
      left -= 1;
      if (left <= 0) { count.textContent = '0'; button.disabled = false; layer.querySelector('.promo-count').innerHTML = 'Thanks for supporting the creator.'; button.textContent = 'Continue'; clearInterval(timer); }
      else count.textContent = String(left);
    }, 1000);
    button.addEventListener('click', finish, { once: true });
  });
  return promoGate;
}
const parseEp = (key) => { const m = /^s(\d+)e(\d+)$/i.exec(String(key || '')); return m ? { s: Number(m[1]), e: Number(m[2]) } : { s: 0, e: 0 }; };
const shortEp = (label) => String(label || '').split(' — ')[0];
const epTitle = (ep) => ep.label.replace(/^S\d+E\d+\s*[—-]?\s*/i, '').trim() || `Episode ${parseEp(ep.key).e}`;
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
function groupSeasons(episodes) {
  const map = new Map();
  for (const ep of episodes) { const { s } = parseEp(ep.key); if (!map.has(s)) map.set(s, []); map.get(s).push(ep); }
  for (const list of map.values()) list.sort((a, b) => parseEp(a.key).e - parseEp(b.key).e);
  return new Map([...map.entries()].sort((a, b) => a[0] - b[0]));
}
const epTask = (id, ep) => [...dlTasks.values()].find((t) => t.groupId === id && (t.episode || null) === (ep || null));

function paintEpisodeStates(id) {
  document.querySelectorAll('#episodes [data-state]').forEach((el) => {
    const t = epTask(id, el.dataset.state);
    el.textContent = !t ? '' : t.status === 'done' ? '✓ Saved' : t.status === 'error' ? 'Failed' : t.status === 'downloading' ? `${pctOf(t)}%` : t.status === 'resolving' ? '…' : 'Queued';
    el.dataset.s = t?.status || '';
  });
}

async function titlePage(id) {
  app.innerHTML = '<div class="loading"><i></i><span>Loading title…</span></div>';
  try {
    const data = await api(`/api/title/${encodeURIComponent(id)}`);
    const mi = matureInfo({ id, title: data.title, overview: data.overview });
    if (mi.mature) {
      const ok = await confirmAccess({ id, title: data.title, reasons: mi.reasons });
      if (!ok) { location.hash = '#/'; return; }
    } else rememberTaste(data.title);
    const episodes = data.episodes || [];
    const seasons = groupSeasons(episodes);
    const isSeries = episodes.length > 0;
    let season = [...seasons.keys()][0];
    let current = isSeries ? seasons.get(season)[0].key : null;
    const seasonSelect = seasons.size > 1 ? `<label class="episode-picker">Season<select id="season">${[...seasons.entries()].map(([n, l]) => `<option value="${n}">Season ${n} · ${l.length} ep</option>`).join('')}</select></label>` : '';
    const sourceLabel = data.isShort || /^wefeedshort:/i.test(String(id)) ? 'WeFeed · Short drama' : `${itemSource({ ...data, id }) || 'Verified catalogue'} · ${data.type || 'Feature'}`;
    app.innerHTML = `<section class="detail-hero" style="--poster:url('${esc(data.poster || '')}')"><div class="detail-poster">${data.poster ? `<img src="${esc(data.poster)}" alt="">` : '<div class="poster-placeholder"></div>'}</div><div class="detail-copy"><span class="eyebrow">${esc(sourceLabel)}</span><h1>${esc(data.title)}</h1><div class="meta"><span>${esc(data.year || '')}</span><span>HD</span>${mi.mature ? '<span class="age-chip">18+</span>' : '<span>Not rated</span>'}${isSeries ? `<span>${seasons.size} season${seasons.size > 1 ? 's' : ''} · ${episodes.length} episodes</span>` : ''}</div>${mi.mature ? `<div class="advisory"><b>18+</b><span>${esc(mi.reasons.join(' · '))}</span></div>` : ''}<p>${esc(data.overview || 'A new story is waiting for you.')}</p><button id="flag-18" class="linkish">${mi.mature ? 'Not 18+? Remove the label' : 'Mark this title as 18+'}</button><div class="actions"><button id="play" class="primary">▶ Play</button><button id="download" class="secondary">⇩ Download</button></div><div id="title-status"></div></div></section>${isSeries ? `<section class="content-section"><div class="row-heading"><h2>Episodes</h2>${seasonSelect}</div><div id="episodes" class="ep-list"></div></section>` : ''}<section class="content-section"><div class="row-heading"><h2>More details</h2></div><div class="detail-facts"><span><b>Title</b>${esc(data.title)}</span><span><b>Format</b>${esc(data.type || 'Movie')}</span><span><b>Source</b>${esc(sourceLabel)}</span><span><b>Offline</b>Private browser storage</span></div></section>`;
    const status = document.getElementById('title-status');
    const playBtn = document.getElementById('play');
    const watchHash = (ep) => `#/watch/${encodeURIComponent(id)}${ep ? `?ep=${encodeURIComponent(ep)}` : ''}`;
    const paintPlay = () => { playBtn.textContent = isSeries ? `▶ Play ${shortEp(episodes.find((e) => e.key === current)?.label || current)}` : '▶ Play'; };
    const box = document.getElementById('episodes');
    const paintEpisodes = () => {
      if (!box) return;
      box.innerHTML = (seasons.get(season) || []).map((ep) => `<div class="ep-row ${ep.key === current ? 'sel' : ''}"><button class="ep-main" data-pick="${esc(ep.key)}"><b>${parseEp(ep.key).e}</b><span>${esc(epTitle(ep))}</span></button><span class="ep-state" data-state="${esc(ep.key)}"></span><button class="ep-btn" data-play="${esc(ep.key)}" aria-label="Play episode">▶</button><button class="ep-btn" data-dl="${esc(ep.key)}" aria-label="Download episode">⇩</button></div>`).join('');
      paintEpisodeStates(id);
    };
    paintPlay(); paintEpisodes();
    box?.addEventListener('click', (event) => {
      const el = event.target.closest('[data-pick],[data-play],[data-dl]');
      if (!el) return;
      if (el.dataset.pick) { current = el.dataset.pick; paintPlay(); paintEpisodes(); }
      else if (el.dataset.play) location.hash = watchHash(el.dataset.play);
      else if (el.dataset.dl) { const ep = episodes.find((e) => e.key === el.dataset.dl); queueDownloads({ id, data, items: [{ key: ep.key, label: ep.label }], resolution: Number(localStorage.getItem('free.dlq')) || null, out: status }); }
    });
    document.getElementById('season')?.addEventListener('change', (event) => { season = Number(event.target.value); current = seasons.get(season)[0].key; paintPlay(); paintEpisodes(); });
    playBtn.onclick = () => { location.hash = watchHash(current); };
    document.getElementById('flag-18').onclick = () => { if (mi.mature) unflag(id); else { flag(id); markConfirmed(id); } titlePage(id); };
    document.getElementById('download').onclick = () => openDownloadSheet({ id, data, seasons, season, current, out: status });
  } catch (error) { app.innerHTML = errBox(error); }
}

function openDownloadSheet({ id, data, seasons, season, current, out }) {
  document.querySelector('.sheet-backdrop')?.remove();
  const episodes = data.episodes || [];
  const isSeries = episodes.length > 0;
  const cur = episodes.find((e) => e.key === current) || episodes[0];
  const options = [];
  if (!isSeries) options.push({ head: 'Movie' }, { t: data.title, s: 'Full movie · 1 file', items: [{ key: null, label: '' }] });
  else {
    options.push({ head: 'This episode' }, { t: cur.label, s: 'Only this episode', items: [{ key: cur.key, label: cur.label }] });
    options.push({ head: 'Season' });
    for (const [n, list] of seasons) options.push({ t: `Season ${n}`, s: `${list.length} episode${list.length > 1 ? 's' : ''}${n === season ? ' · currently open' : ''}`, items: list.map((e) => ({ key: e.key, label: e.label })) });
    options.push({ head: 'Entire series' }, { t: `All ${seasons.size} season${seasons.size > 1 ? 's' : ''}`, s: `${episodes.length} episodes · downloaded one after another, 3 at a time`, items: episodes.map((e) => ({ key: e.key, label: e.label })) });
  }
  const qs = [['', 'Best available'], ['2160', '4K · 2160p'], ['1080', 'Full HD · 1080p'], ['720', 'HD · 720p'], ['480', 'SD · 480p'], ['360', 'Low · 360p (saves data)']];
  const savedQ = localStorage.getItem('free.dlq') || '';
  const sheet = document.createElement('div');
  sheet.className = 'sheet-backdrop';
  sheet.innerHTML = `<div class="sheet" role="dialog" aria-label="Download options"><div class="sheet-grab"></div><h3>Download</h3><p class="sheet-sub">${esc(data.title)}</p><div class="sheet-avail" id="sheet-avail" data-s="check">Checking availability…</div><label class="sheet-field">Quality<select id="dl-quality">${qs.map(([v, l]) => `<option value="${v}" ${v === savedQ ? 'selected' : ''}>${l}</option>`).join('')}</select></label>${options.map((o, i) => o.head ? `<div class="sheet-head">${esc(o.head)}</div>` : `<button class="sheet-opt" data-i="${i}"><b>${esc(o.t)}</b><small>${esc(o.s)}</small><span>⇩</span></button>`).join('')}<p class="sheet-foot" id="sheet-foot">Items already saved are skipped.</p><button class="ghost sheet-cancel">Cancel</button></div>`;
  document.body.appendChild(sheet);
  const availEl = document.getElementById('sheet-avail');
  const optBtns = () => sheet.querySelectorAll('.sheet-opt');
  let checkSeq = 0;
  async function checkAvail() {
    const seq = ++checkSeq;
    availEl.dataset.s = 'check'; availEl.textContent = 'Checking availability…';
    optBtns().forEach((b) => { b.disabled = true; });
    const quality = Number(document.getElementById('dl-quality').value) || undefined;
    let ok = false; let msg = '';
    const cached = verifiedFresh(id, isSeries ? cur.key : undefined, quality);
    if (cached) {
      ok = true; msg = `Verified${cached.selectedResolution ? ` · ${cached.selectedResolution}p` : ''}${cached.size ? ` · ${fmt(cached.size)}` : ''}`;
      availEl.dataset.s = 'ok'; availEl.textContent = `✓ ${msg} · checked recently`;
      optBtns().forEach((b) => { b.disabled = false; });
      return;
    }
    try {
      const r = await api('/api/resolve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, episode: isSeries ? cur.key : undefined, resolution: quality }) });
      if (!r.download && !(r.candidates || []).some((candidate) => candidate.download)) throw new Error('This source has no downloadable file route.');
      let resp; let lastSourceError;
      for (const candidate of (r.candidates || [{ stream: r.stream, download: r.download }])) {
        const probe = await fetch(candidate.download || r.download || candidate.stream, { headers: { range: 'bytes=0-0' } });
        if (probe.ok) { resp = probe; break; }
        lastSourceError = probe;
        try { await probe.body?.cancel(); } catch { /* ignore */ }
      }
      if (!resp) { const b = await lastSourceError?.json().catch(() => ({})); throw new Error(b?.message || `The source answered HTTP ${lastSourceError?.status || 502}.`); }
      const ct = resp.headers.get('content-type') || '';
      const cr = resp.headers.get('content-range') || '';
      let size = Number(cr.split('/')[1]) || null;
      if (size == null && resp.status === 200 && resp.headers.has('content-length')) size = Number(resp.headers.get('content-length'));
      try { await resp.body?.cancel(); } catch { /* ignore */ }
      if (/^(text\/|application\/json)/.test(ct)) throw new Error('The source returned a web page instead of a video.');
      if (size != null && size < 65536) throw new Error('The source returned an empty or tiny file.');
      ok = true; msg = `Available${r.selectedResolution ? ` · ${r.selectedResolution}p` : ''}${size ? ` · ${fmt(size)}` : ''}${isSeries ? ` (checked ${shortEp(cur.label)})` : ''}`;
      localStorage.setItem(verifiedKey(id, isSeries ? cur.key : undefined, quality), JSON.stringify({ at: Date.now(), selectedResolution: r.selectedResolution || quality || null, size: size || 0 }));
    } catch (e) { msg = e.message || 'Not available right now.'; }
    if (seq !== checkSeq || !document.body.contains(sheet)) return;
    availEl.dataset.s = ok ? 'ok' : 'bad';
    availEl.textContent = ok ? `✓ ${msg}` : `✕ Not available — ${msg} (tap here to check again)`;
    optBtns().forEach((b) => { b.disabled = !ok; });
  }
  availEl.onclick = () => { if (availEl.dataset.s === 'bad') checkAvail(); };
  document.getElementById('dl-quality').addEventListener('change', checkAvail);
  checkAvail();
  navigator.storage?.estimate?.().then(({ usage, quota }) => { const f = document.getElementById('sheet-foot'); if (f && quota) f.textContent = `Free space about ${fmt(Math.max(0, quota - usage))}. Items already saved are skipped.`; }).catch(() => {});
  const close = () => sheet.remove();
  sheet.addEventListener('click', (event) => {
    if (event.target === sheet || event.target.closest('.sheet-cancel')) return close();
    const b = event.target.closest('.sheet-opt');
    if (!b) return;
    const quality = document.getElementById('dl-quality').value;
    localStorage.setItem('free.dlq', quality);
    close();
    queueDownloads({ id, data, items: options[Number(b.dataset.i)].items, resolution: Number(quality) || null, out });
  });
}

function playerHint(kind) {
  return kind === 'hls'
    ? 'HLS playback depends on browser support. Safari and many mobile browsers support it natively.'
    : 'Swipe up/down on the left half for brightness and on the right half for volume. Swipe sideways to seek. Double-tap the left or right side to skip 10 s. Pinch to zoom. Tap once for controls.';
}

async function watchPage(id, episode) {
  app.innerHTML = '<div class="loading"><i></i><span>Preparing your stream…</span></div>';
  try {
    const [firstResponse, meta] = await Promise.all([resolveStream(id, episode), api(`/api/title/${encodeURIComponent(id)}`).catch(() => null)]);
    const profile = networkProfile();
    let first = firstResponse;
    const advertised = (first.resolutions || []).map(Number).filter((height) => Number.isFinite(height));
    const cellularCap = Number(profile.maxHeight) || 0;
    if (cellularCap && advertised.some((height) => height > cellularCap)) {
      try { first = await resolveStream(id, episode, cellularCap); } catch { /* keep the already playable source */ }
    }
    const wi = matureInfo({ id, title: meta?.title, overview: meta?.overview });
    if (wi.mature && !(await confirmAccess({ id, title: meta?.title || 'This title', reasons: wi.reasons }))) { location.hash = '#/'; return; }
    let resolved = first;
    let candidateIndex = 0;
    const epLabel = episode ? ((meta?.episodes || []).find((e) => e.key === episode)?.label || episode) : '';
    const title = meta ? `${meta.title}${epLabel ? ` · ${epLabel}` : ''}` : (epLabel || 'Now playing');
    let res = capQuality(resolved.selectedResolution, profile);
    let autoQuality = true;
    let lastAdapt = 0;
    let abrState = newAbrState(profile);
    let switchingQuality = false;
    app.innerHTML = `<div class="player-top"><a href="${titleUrl(id)}" class="back">← Back to title</a><span class="player-badge">${resolved.kind === 'hls' ? 'LIVE STREAM' : 'STREAMING'}</span></div><div id="vp-host" class="vp-host"></div><div class="player-controls"><div><span class="eyebrow">Now playing</span><h2>${esc(title)}</h2></div>${qualitySelect(capLadder(resolved.resolutions, profile), res)}</div><div id="player-message" class="notice subtle">${playerHint(resolved.kind)}</div><div id="clip-editor"></div>`;
    const message = document.getElementById('player-message');
    const posKey = `free.pos.${id}|${episode || ''}`;
    const resumeItem = { id, title: meta?.title || title, poster: meta?.poster || '', episode: episode || '', episodeLabel: epLabel || '', progress: 0, updatedAt: Date.now() };
    const subs = (r) => (r.subtitles || []).map((s) => ({ src: s.src, label: s.label, srclang: subtitleCode(s.lang) }));
    let vp;
    let watchedMs = 0;
    let watchTick = Date.now();
    let watchGateOpen = false;
    const switchQuality = async (r, fromAdaptive = false, reason = 'manual') => {
      if (switchingQuality) return;
      switchingQuality = true;
      message.textContent = 'Switching quality…';
      try {
        autoQuality = r === 'auto' || fromAdaptive;
        const requested = r === 'auto' ? undefined : capQuality(Number(r), profile);
        resolved = await resolveStream(id, episode, requested);
        candidateIndex = 0;
        const maxSource = Math.max(...(resolved.resolutions || []).map(Number).filter((n) => n > 0), 0);
        const nextQuality = requested || capQuality(resolved.selectedResolution, profile);
        const previous = res;
        // When the source is larger, the gateway transcodes to the requested
        // target. When the source is smaller, keep the provider's real height
        // instead of displaying an impossible/upscaled quality.
        res = nextQuality && (!maxSource || nextQuality <= maxSource) ? nextQuality : (resolved.selectedResolution || nextQuality);
        vp.setSource(resolved.stream, { startAt: vp.video.currentTime, tracks: subs(resolved), qualities: capLadder(resolved.resolutions, profile), selectedQuality: res });
        const sel = document.getElementById('quality'); if (sel) sel.value = autoQuality ? 'auto' : String(capQuality(res, profile));
        if (previous && res && previous !== res) { lastAdapt = Date.now(); logLevelSwitched(previous, res, reason, abrState.slow, 0); }
        message.textContent = autoQuality ? 'Auto quality enabled.' : 'Quality switched.';
      } catch (error) { message.innerHTML = errBox(error); }
      finally { switchingQuality = false; }
    };
    vp = mountPlayer(document.getElementById('vp-host'), {
      src: resolved.stream, title, kind: resolved.kind, allowShortMedia: false, tracks: subs(resolved), qualities: capLadder(resolved.resolutions, profile), selectedQuality: res,
      startAt: Number(localStorage.getItem(posKey) || 0),
      onProgress: async (t, d) => {
        try {
          if (Number.isFinite(d) && d - t < 60) { localStorage.removeItem(posKey); removeContinue(id, episode || ''); }
          else {
            localStorage.setItem(posKey, String(Math.floor(t)));
            saveContinue({ ...resumeItem, progress: Number.isFinite(d) && d > 0 ? Math.round((t / d) * 100) : 8, updatedAt: Date.now() });
          }
        } catch { /* ignore */ }
        if (autoQuality && Date.now() - lastAdapt > ABR_CONFIG.abrSwitchInterval && vp?.video?.buffered?.length) {
          const v = vp.video; let end = 0;
          for (let i = 0; i < v.buffered.length; i += 1) if (v.buffered.start(i) <= t + 0.5) end = Math.max(end, v.buffered.end(i));
          const ahead = Math.min(ABR_CONFIG.maxMaxBufferLength, Math.max(0, end - t));
          abrState = updateEstimate({ ...abrState, lastAhead: ahead }, profile);
          const maxSource = Math.max(...(resolved.resolutions || []).map(Number).filter((n) => n > 0), 0);
          const ladder = capLadder([1080, 720, 540, 480, 360].filter((height) => !maxSource || height <= maxSource), profile);
          const current = Number(res || resolved.selectedResolution || ladder[ladder.length - 1] || 360);
          const next = chooseNext({ ahead, current, ladder, estimateBps: abrState.slow, profile, lastSwitchAt: lastAdapt });
          if (next) await switchQuality(next.quality, true, next.reason);
        }
      },
      onQuality: (quality) => switchQuality(capQuality(quality, profile), false, 'manual'),
      onClip: (video) => mountClipEditor(document.getElementById('clip-editor'), { video, title }),
      onRetry: async (automatic = false) => {
        const candidates = resolved.candidates || [];
        if (candidateIndex + 1 < candidates.length) {
          candidateIndex += 1;
          const next = candidates[candidateIndex];
          return { src: next.stream, tracks: subs(resolved) };
        }
        if (automatic) return null;
        resolved = await resolveStream(id, episode, res);
        candidateIndex = 0;
        return { src: resolved.stream, tracks: subs(resolved) };
      },
    });
    activePlayer = vp;
    watchTimer = setInterval(async () => {
      const now = Date.now();
      if (!vp?.video || vp.video.paused || document.visibilityState !== 'visible') { watchTick = now; return; }
      watchedMs += Math.max(0, now - watchTick);
      watchTick = now;
      if (watchedMs < 50 * 60 * 1000 || watchGateOpen) return;
      watchGateOpen = true;
      vp.video.pause();
      await showPromoGate('watch');
      watchedMs = 0;
      watchTick = Date.now();
      watchGateOpen = false;
      if (activePlayer === vp && document.visibilityState === 'visible') vp.video.play().catch(() => {});
    }, 1000);
    document.getElementById('quality')?.addEventListener('change', (event) => switchQuality(event.target.value === 'auto' ? 'auto' : capQuality(Number(event.target.value), profile), false, 'manual'));
  } catch (error) { app.innerHTML = errBox(error) + `<a class="secondary back-button" href="${titleUrl(id)}">← Back to title</a>`; }
}

// ---------- downloads: IndexedDB is the single source of truth, the service worker does the work ----------
const DB_NAME = 'free-downloads-v1';
const STORE = 'tasks';
let dbp;
const openDb = () => (dbp ||= new Promise((resolve, reject) => {
  const r = indexedDB.open(DB_NAME, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'taskId' });
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
}));
const dbTx = async (mode, fn) => {
  const db = await openDb();
  return new Promise((resolve, reject) => { const t = db.transaction(STORE, mode); const req = fn(t.objectStore(STORE)); t.oncomplete = () => resolve(req?.result); t.onerror = () => reject(t.error); });
};
const dbAll = () => dbTx('readonly', (s) => s.getAll());
const dbPut = (task) => dbTx('readwrite', (s) => s.put(task));
const dbDel = (id) => dbTx('readwrite', (s) => s.delete(id));

const dlTasks = new Map();
const removed = new Set();
const isActive = (s) => s === 'queued' || s === 'resolving' || s === 'downloading';
const pctOf = (t) => (t.status === 'done' ? 100 : t.total ? Math.min(99, Math.floor(((t.received || 0) / t.total) * 100)) : 0);
function counts() {
  const c = { downloading: 0, queued: 0, done: 0, error: 0 };
  for (const t of dlTasks.values()) { if (t.status === 'downloading' || t.status === 'resolving') c.downloading += 1; else if (t.status === 'queued') c.queued += 1; else if (t.status === 'done') c.done += 1; else c.error += 1; }
  return c;
}
function paintBadge() {
  const badge = document.querySelector('#nav-dl .nav-badge');
  if (!badge) return;
  const c = counts(); const n = c.downloading + c.queued;
  badge.hidden = n === 0; badge.textContent = String(n);
  document.title = n ? `(${n}↓) free❤️‍🔥` : 'free❤️‍🔥';
}
async function swPost(message) {
  if (!('serviceWorker' in navigator)) return false;
  const reg = await navigator.serviceWorker.ready;
  const worker = reg.active || navigator.serviceWorker.controller;
  if (!worker) return false;
  worker.postMessage(message);
  return true;
}
function syncDownloads() {
  const open = [...dlTasks.values()].filter((t) => isActive(t.status));
  if (open.length) swPost({ type: 'SYNC', tasks: open }).catch(() => {});
}
async function removeFile(file) { if (!file || !navigator.storage?.getDirectory) return; try { const root = await navigator.storage.getDirectory(); await root.removeEntry(file); } catch { /* already gone */ } }

async function loadDownloads() {
  try {
    const all = await dbAll();
    dlTasks.clear();
    (all || []).forEach((t) => dlTasks.set(t.taskId, t));
    for (const t of [...dlTasks.values()]) { // old 0-byte "ready" rows are failures, not downloads
      if (t.status === 'done' && (t.size || t.received || 0) < 65536) {
        const bad = { ...t, status: 'error', error: 'The saved file is empty (0 bytes). Delete it and try again.' };
        dlTasks.set(t.taskId, bad); await dbPut(bad);
      }
    }
    // one-time import of the old localStorage list (finished files only)
    const legacy = JSON.parse(localStorage.getItem('free.downloads') || '[]');
    for (const l of legacy) {
      if (l.taskId && l.file && l.status === 'done' && !dlTasks.has(l.taskId)) {
        const t = { ...l, groupId: l.taskId, groupName: l.name, id: null, received: l.size || 0, total: l.size || 0, pct: 100 };
        dlTasks.set(t.taskId, t); await dbPut(t);
      }
    }
    if (legacy.length) localStorage.removeItem('free.downloads');
  } catch { /* storage unavailable */ }
  onTasksChanged();
  syncDownloads();
}

async function queueDownloads({ id, data, items, resolution, out }) {
  await showPromoGate('download');
  if (!navigator.storage?.getDirectory) { out.innerHTML = '<div class="notice error">This browser does not support private downloads.</div>'; return; }
  if (!('serviceWorker' in navigator)) { out.innerHTML = '<div class="notice error">Background downloads are not supported by this browser.</div>'; return; }
  const di = matureInfo({ id, title: data.title, overview: data.overview });
  if (di.mature && !(await confirmAccess({ id, title: data.title, reasons: di.reasons }))) return;
  const fresh = [];
  let skipped = 0;
  const base = Date.now();
  for (const [index, item] of items.entries()) {
    const key = item.key || null;
    const dup = [...dlTasks.values()].find((t) => t.groupId === id && (t.episode || null) === key);
    if (dup && dup.status !== 'error') { skipped += 1; continue; }
    if (dup) { removed.add(dup.taskId); dlTasks.delete(dup.taskId); await dbDel(dup.taskId).catch(() => {}); await removeFile(dup.file); }
    fresh.push({
      taskId: uuid(), groupId: id, groupName: data.title, id, episode: key, epLabel: item.label || '',
      name: key ? `${data.title} · ${shortEp(item.label || key)}` : data.title,
      resolution: resolution || null, kind: 'file', file: null, received: 0, total: 0, pct: 0, size: 0,
      date: base + index, status: 'queued', type: 'video/mp4', error: null, mature: di.mature, reasons: di.reasons,
    });
  }
  if (!fresh.length) { out.innerHTML = `<div class="notice">Nothing new to download — ${skipped} item${skipped === 1 ? ' is' : 's are'} already saved or queued. <a href="#/downloads">Open downloads →</a></div>`; return; }
  for (const t of fresh) { dlTasks.set(t.taskId, t); await dbPut(t); }
  onTasksChanged();
  const ok = await swPost({ type: 'DOWNLOAD_BATCH', tasks: fresh });
  out.innerHTML = ok
    ? `<div class="notice success">Queued ${fresh.length} download${fresh.length > 1 ? 's' : ''}${skipped ? ` · ${skipped} already saved` : ''}. Up to three run together. <a href="#/downloads">Watch progress →</a></div>`
    : '<div class="notice error">The background worker is not ready yet. Reload the page and try again.</div>';
}

const statusText = (t) => t.status === 'done' ? `Ready · ${fmt(t.size || t.received || 0)}`
  : t.status === 'error' ? `Failed · ${t.error || 'Download failed'}`
    : t.status === 'downloading' ? `Downloading · ${fmt(t.received || 0)}${t.total ? ` / ${fmt(t.total)}` : ''}`
      : t.status === 'resolving' ? 'Preparing stream…' : 'Waiting in queue';
const pctLabel = (t) => (t.status === 'done' ? '✓' : t.status === 'queued' ? '—' : t.status === 'resolving' ? '…' : t.status === 'error' ? '!' : `${pctOf(t)}%`);
const rowButtons = (t) => t.status === 'done' ? `<button data-act="play" data-id="${esc(t.taskId)}" class="secondary">▶ Play</button><button data-act="delete" data-id="${esc(t.taskId)}" class="ghost">Delete</button>`
  : t.status === 'error' ? `${t.id ? `<button data-act="retry" data-id="${esc(t.taskId)}" class="secondary">↻ Retry</button>` : ''}<button data-act="delete" data-id="${esc(t.taskId)}" class="ghost">Delete</button>`
    : `<button data-act="cancel" data-id="${esc(t.taskId)}" class="ghost">Cancel</button>`;
function rowHTML(t, grouped) {
  const title = grouped && t.epLabel ? t.epLabel : t.name;
  return `<div class="download-item dl-row" data-task="${esc(t.taskId)}" data-status="${esc(t.status)}"><div class="dl-main"><b>${t.mature ? '<span class="age-chip sm">18+</span> ' : ''}${esc(title)}</b><small class="dl-status">${esc(statusText(t))}</small>${t.status === 'done' ? '' : `<div class="progress"><i style="width:${pctOf(t)}%"></i></div>`}</div><span class="dl-pct">${pctLabel(t)}</span><div class="actions">${rowButtons(t)}</div></div>`;
}
function renderDownloadList() {
  const list = document.getElementById('dl-list');
  if (!list) return;
  const all = [...dlTasks.values()];
  if (!all.length) { list.innerHTML = '<div class="notice">No downloads yet. Open a title and tap Download — for series you can save an episode, a season or everything.</div>'; return; }
  const groups = new Map();
  for (const t of all) { const g = t.groupId || t.taskId; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(t); }
  const ordered = [...groups.entries()].map(([gid, tasks]) => {
    tasks.sort((a, b) => { const x = parseEp(a.episode), y = parseEp(b.episode); return x.s - y.s || x.e - y.e || a.date - b.date; });
    return [gid, tasks, Math.max(...tasks.map((t) => t.date || 0))];
  }).sort((a, b) => b[2] - a[2]);
  list.innerHTML = ordered.map(([gid, tasks]) => {
    const series = tasks.some((t) => t.episode);
    if (!series) return tasks.map((t) => rowHTML(t, false)).join('');
    return `<section class="dl-group" data-group="${esc(gid)}"><header class="dl-group-head"><div><b>${tasks.some((x) => x.mature) ? '<span class="age-chip sm">18+</span> ' : ''}${esc(tasks[0].groupName)}</b><small class="dl-g-sub"></small></div><span class="dl-g-pct"></span><div class="actions"><button data-act="group-delete" data-group="${esc(gid)}" class="ghost">Delete all</button></div></header><div class="progress"><i class="dl-g-bar"></i></div>${tasks.map((t) => rowHTML(t, true)).join('')}</section>`;
  }).join('');
  paintAll();
}
function paintAll() {
  const list = document.getElementById('dl-list');
  if (!list) return;
  list.querySelectorAll('.dl-row').forEach((row) => {
    const t = dlTasks.get(row.dataset.task);
    if (!t) return;
    row.querySelector('.dl-status').textContent = statusText(t);
    row.querySelector('.dl-pct').textContent = pctLabel(t);
    const bar = row.querySelector('.progress i'); if (bar) bar.style.width = `${pctOf(t)}%`;
  });
  list.querySelectorAll('.dl-group').forEach((g) => {
    const tasks = [...dlTasks.values()].filter((t) => (t.groupId || t.taskId) === g.dataset.group);
    if (!tasks.length) return;
    const done = tasks.filter((t) => t.status === 'done').length;
    const act = tasks.filter((t) => t.status === 'downloading' || t.status === 'resolving').length;
    const waiting = tasks.filter((t) => t.status === 'queued').length;
    const failed = tasks.filter((t) => t.status === 'error').length;
    const pct = Math.round(tasks.reduce((a, t) => a + pctOf(t), 0) / tasks.length);
    g.querySelector('.dl-g-sub').textContent = `${done} of ${tasks.length} episode${tasks.length > 1 ? 's' : ''} ready${act ? ` · ${act} downloading` : ''}${waiting ? ` · ${waiting} waiting` : ''}${failed ? ` · ${failed} failed` : ''}`;
    g.querySelector('.dl-g-pct').textContent = `${pct}%`;
    g.querySelector('.dl-g-bar').style.width = `${pct}%`;
  });
  paintSummary();
}
function renderSummary() {
  const box = document.getElementById('dl-summary');
  if (!box) return;
  box.innerHTML = '<div class="dl-sum-top"><span class="dl-chip live"><b id="sum-act">0</b> downloading</span><span class="dl-chip"><b id="sum-q">0</b> queued</span><span class="dl-chip"><b id="sum-done">0</b> ready</span><span class="dl-chip bad" id="sum-bad-chip" hidden><b id="sum-bad">0</b> failed</span></div><div class="progress"><i id="sum-bar"></i></div><small id="sum-line"></small><div class="actions"><button class="secondary" data-act="retry-all" id="sum-retry" hidden>↻ Retry failed</button><button class="ghost" data-act="cancel-all" id="sum-cancel" hidden>Cancel all</button><button class="ghost" data-act="clear-done" id="sum-clear" hidden>Clear finished</button></div>';
  navigator.storage?.estimate?.().then(({ usage, quota }) => { const el = document.getElementById('sum-line'); if (el) el.dataset.storage = quota ? `Storage ${fmt(usage)} of ${fmt(quota)}` : ''; paintSummary(); }).catch(() => {});
}
function paintSummary() {
  const el = document.getElementById('sum-act');
  if (!el) return;
  const c = counts();
  el.textContent = c.downloading;
  document.getElementById('sum-q').textContent = c.queued;
  document.getElementById('sum-done').textContent = c.done;
  document.getElementById('sum-bad').textContent = c.error;
  document.getElementById('sum-bad-chip').hidden = !c.error;
  const active = [...dlTasks.values()].filter((t) => t.status === 'downloading' && t.total);
  const rec = active.reduce((a, t) => a + (t.received || 0), 0), tot = active.reduce((a, t) => a + t.total, 0);
  const pct = tot ? Math.floor((rec / tot) * 100) : 0;
  document.getElementById('sum-bar').style.width = `${pct}%`;
  const line = document.getElementById('sum-line');
  line.textContent = [tot ? `Overall ${pct}% · ${fmt(rec)} of ${fmt(tot)}` : (c.downloading + c.queued ? 'Starting…' : 'Nothing downloading'), line.dataset.storage].filter(Boolean).join(' · ');
  document.getElementById('sum-retry').hidden = !c.error;
  document.getElementById('sum-cancel').hidden = !(c.downloading + c.queued);
  document.getElementById('sum-clear').hidden = !c.done;
}
function onTasksChanged() {
  paintBadge();
  if (location.hash.startsWith('#/downloads')) renderDownloadList();
  const m = /^#\/title\/(.+)$/.exec(location.hash);
  if (m) paintEpisodeStates(decodeURIComponent(m[1]));
}
function onTaskUpdate(task, prevStatus) {
  paintBadge();
  const m = /^#\/title\/(.+)$/.exec(location.hash);
  if (m) paintEpisodeStates(decodeURIComponent(m[1]));
  if (!location.hash.startsWith('#/downloads')) return;
  const row = document.querySelector(`.dl-row[data-task="${task.taskId}"]`);
  if (!row || prevStatus !== task.status) renderDownloadList(); else paintAll();
}

async function removeTask(t, cancelling) {
  removed.add(t.taskId);
  if (cancelling || isActive(t.status)) await swPost({ type: 'CANCEL', taskId: t.taskId }).catch(() => {});
  await removeFile(t.file);
  dlTasks.delete(t.taskId);
  await dbDel(t.taskId).catch(() => {});
}
async function retryTask(t) {
  removed.delete(t.taskId);
  const next = { ...t, status: 'queued', error: null };
  dlTasks.set(t.taskId, next);
  await dbPut(next);
  await swPost({ type: 'DOWNLOAD', task: next });
}
async function playDownload(t) {
  if (t.mature && !(await confirmAccess({ id: t.groupId || t.taskId, title: t.groupName || t.name, reasons: t.reasons || [] }))) return;
  try {
    const root = await navigator.storage.getDirectory();
    const file = await (await root.getFileHandle(t.file)).getFile();
    stopPlayer();
    const host = document.getElementById('download-player');
    const clipHost = document.getElementById('download-clip-editor');
    const key = `free.pos.dl.${t.taskId}`;
    activePlayer = mountPlayer(host, {
      src: URL.createObjectURL(file.slice(0, file.size, /^video\//.test(t.type || '') ? t.type : 'video/mp4')), title: t.name, kind: 'local', probe: false,
      allowShortMedia: true,
      info: { size: file.size, mime: t.type || 'video/mp4', ranges: true }, startAt: Number(localStorage.getItem(key) || 0),
      onProgress: (x, d) => { try { if (Number.isFinite(d) && d - x < 60) localStorage.removeItem(key); else localStorage.setItem(key, String(Math.floor(x))); } catch { /* ignore */ } },
      onClip: (video) => mountClipEditor(clipHost, { video, title: t.name }),
    });
    host.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch { alert('This file is no longer in browser storage. Download it again.'); }
}
async function downloadsClick(event) {
  const b = event.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act, t = dlTasks.get(b.dataset.id);
  if (act === 'play' && t) return playDownload(t);
  if (act === 'cancel' && t) await removeTask(t, true);
  else if (act === 'delete' && t) await removeTask(t, false);
  else if (act === 'retry' && t) await retryTask(t);
  else if (act === 'group-delete') {
    const list = [...dlTasks.values()].filter((x) => (x.groupId || x.taskId) === b.dataset.group);
    if (!confirm(`Delete ${list.length} download${list.length > 1 ? 's' : ''}?`)) return;
    for (const x of list) await removeTask(x, false);
  } else if (act === 'retry-all') { for (const x of [...dlTasks.values()].filter((y) => y.status === 'error' && y.id)) await retryTask(x); }
  else if (act === 'cancel-all') { if (!confirm('Cancel every active download?')) return; for (const x of [...dlTasks.values()].filter((y) => isActive(y.status))) await removeTask(x, true); }
  else if (act === 'clear-done') { for (const x of [...dlTasks.values()].filter((y) => y.status === 'done')) await removeTask(x, false); }
  else return;
  onTasksChanged();
}
function downloadsPage() {
  app.innerHTML = '<section class="page-heading"><span class="eyebrow">Your library</span><h1>Downloads</h1><p>Private files saved in this browser only. Up to three download at once, even while you browse.</p></section><div class="dl-summary" id="dl-summary"></div><div id="dl-list" class="download-list"></div><div id="download-player" class="dl-player"></div><div id="download-clip-editor"></div>';
  try { renderSummary(); renderDownloadList(); }
  catch (e) {
    document.getElementById('dl-list').innerHTML = `<div class="notice error"><strong>Downloads could not be shown</strong><span>${esc(e.message)}</span><button id="dl-reset" class="secondary">Reset list &amp; reload</button></div>`;
    document.getElementById('dl-reset').onclick = async () => { try { const db = await openDb(); await new Promise((r) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).clear(); t.oncomplete = r; t.onerror = r; }); } catch { /* ignore */ } localStorage.removeItem('free.downloads'); location.reload(); };
  }
  app.onclick = downloadsClick;
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    const d = event.data || {};
    if (d.type === 'DOWNLOAD_UPDATE') {
      const task = d.task;
      if (removed.has(task.taskId)) return;
      const prev = dlTasks.get(task.taskId)?.status;
      dlTasks.set(task.taskId, task);
      onTaskUpdate(task, prev);
    } else if (d.type === 'DOWNLOAD_REMOVED') {
      removed.add(d.taskId); dlTasks.delete(d.taskId); onTasksChanged();
    }
  });
}

function aboutPage() {
  app.innerHTML = `<section class="page-heading"><span class="eyebrow">The way you watch</span><h1>Stories, on your terms.</h1><p>A cinematic web app for browsing, streaming and saving titles for private offline playback.</p></section><div class="feature-grid"><div><b>Watch</b><span>Quality controls, subtitles and browser-native playback.</span></div><div><b>Save</b><span>Downloads stay inside your browser’s private storage.</span></div><div><b>Every screen</b><span>Designed for phones first, with desktop room to breathe.</span></div><div><b>18+ labels</b><span>Titles that look mature get an 18+ tag and ask you to confirm first. Use the 18+ switch on the home screen to hide them completely.</span></div></div><section class="siteguard-panel"><div><span class="eyebrow">SiteGuard</span><h2>Protected while you watch</h2><p>Embedded defensive monitoring keeps resolver traffic bounded and the media relay safer without collecting viewer history.</p></div><div class="siteguard-status" id="siteguard-status"><span class="loading compact"><i></i>Checking protection status…</span></div></section><div class="social-row"><a href="https://instagram.com/try_it_nah" target="_blank" rel="noreferrer">◎ Instagram · @try_it_nah</a><span id="whatsapp-link"></span></div>`;
  api('/api/siteguard/status').then((status) => {
    const box = document.getElementById('siteguard-status'); if (!box) return;
    box.innerHTML = `<div class="siteguard-live"><i></i><b>${status.ok ? 'Protection active' : 'Protection needs attention'}</b></div><div class="siteguard-metrics"><span><b>${Number(status.requests || 0).toLocaleString()}</b><small>requests observed</small></span><span><b>${Number(status.blocked || 0).toLocaleString()}</b><small>rate-limited</small></span><span><b>${Number(status.errors || 0).toLocaleString()}</b><small>server errors</small></span></div><small class="siteguard-note">${esc((status.protections || []).join(' · '))}</small>`;
  }).catch(() => { const box = document.getElementById('siteguard-status'); if (box) box.innerHTML = '<div class="siteguard-live muted"><i></i><b>Status unavailable</b></div><small class="siteguard-note">Playback remains available; protection status could not be read.</small>'; });
  api('/api/social').then((social) => { if (social.whatsapp) document.getElementById('whatsapp-link').innerHTML = `<a href="${esc(social.whatsapp)}" target="_blank" rel="noreferrer">◉ WhatsApp</a>`; }).catch(() => {});
}

async function shortsPage() {
  app.innerHTML = `
    <section class="shorts-catalogue-head">
      <div><span class="eyebrow">WeFeed Short</span><h1>Short Dramas</h1><p>Vertical stories, one episode at a time.</p></div>
      <form id="shorts-search-form" class="shorts-search"><input id="shorts-query" type="search" maxlength="100" placeholder="Search short dramas" autocomplete="off"><button type="submit" aria-label="Search">⌕</button></form>
    </section>
    <section id="shorts-feature" class="shorts-feature" hidden></section>
    <section id="shorts-catalogue" class="shorts-catalogue" aria-live="polite"><div class="loading compact"><i></i><span>Loading the short-drama catalogue…</span></div></section>
    <section id="shorts-feed" class="shorts-feed" hidden aria-label="Vertical short-drama player">
      <button class="shorts-close" id="shorts-close" aria-label="Close player">✕</button>
      <div class="shorts-feed-stage" id="shorts-feed-stage"></div>
      <div class="shorts-feed-nav"><button id="shorts-prev">↑ Previous</button><span id="shorts-feed-counter"></span><button id="shorts-next">↓ Next</button></div>
      <p class="shorts-swipe-hint">Swipe up/down to change episode</p>
    </section>`;
  const form = document.getElementById('shorts-search-form');
  const input = document.getElementById('shorts-query');
  const catalogueRoot = document.getElementById('shorts-catalogue');
  const feature = document.getElementById('shorts-feature');
  const feed = document.getElementById('shorts-feed');
  const stage = document.getElementById('shorts-feed-stage');
  const counter = document.getElementById('shorts-feed-counter');
  let catalogue = [], activePlayer = null, activeTitle = null, episodes = [], episodeIndex = 0, generation = 0, touchY = null;
  const detailCache = new Map();
  const queries = ['new', 'trending', 'love', 'revenge', 'billionaire'];
  const closeFeed = () => { generation++; activePlayer?.destroy(); activePlayer = null; feed.hidden = true; document.body.classList.remove('shorts-playing'); };
  activeShortsFeed = closeFeed;
  const labelFor = (ep, i) => ep?.label || ep?.title || ('Episode ' + (i + 1));
  const detailsFor = async (item) => {
    if (!detailCache.has(item.id)) detailCache.set(item.id, api('/api/title/' + encodeURIComponent(item.id)).catch(() => null));
    return detailCache.get(item.id);
  };
  const countLabel = (item) => item.episodeCount ? `${item.episodeCount} episodes` : 'Short drama';
  function card(item, index) {
    return '<button class="short-drama-card" type="button" data-short-index="' + index + '">' +
      '<span class="short-drama-poster">' + (item.poster ? '<img loading="lazy" referrerpolicy="no-referrer" src="' + esc(item.poster) + '" alt="">' : '<span class="poster-placeholder"></span>') + '<i>▶</i></span>' +
      '<strong>' + esc(item.title) + '</strong><small data-count-for="' + esc(item.id) + '">' + esc(countLabel(item)) + '</small></button>';
  }
  function renderSection(title, items, note = '') {
    if (!items.length) return '';
    return '<section class="shorts-section"><div class="row-heading"><h2>' + esc(title) + '</h2><span>' + esc(note || (items.length + ' titles')) + '</span></div><div class="shorts-grid">' + items.map((item) => card(item, catalogue.indexOf(item))).join('') + '</div></section>';
  }
  function renderFeature(item) {
    if (!item) { feature.hidden = true; return; }
    feature.hidden = false;
    feature.style.setProperty('--feature-poster', `url('${esc(item.poster || '')}')`);
    feature.innerHTML = '<div class="shorts-feature-copy"><span class="eyebrow">Featured short drama</span><h2>' + esc(item.title) + '</h2><p>' + esc(item.overview || 'A new vertical story is ready to watch.') + '</p><div class="shorts-feature-meta"><span>' + esc(countLabel(item)) + '</span><span>Vertical series</span></div><button class="primary" data-feature-index="' + catalogue.indexOf(item) + '">▶ Watch now</button></div>';
    feature.querySelector('[data-feature-index]')?.addEventListener('click', () => playShort(Number(feature.querySelector('[data-feature-index]').dataset.featureIndex)));
  }
  function renderCatalogue(groups, searched = false) {
    catalogueRoot.innerHTML = groups.map(([title, items, note]) => renderSection(title, items, note)).join('') || '<div class="notice">The live WeFeed source returned no short dramas for this view.</div>';
    catalogueRoot.querySelectorAll('[data-short-index]').forEach((el) => el.addEventListener('click', () => playShort(Number(el.dataset.shortIndex))));
    if (!searched) renderFeature(groups[0]?.[1]?.[0]); else { feature.hidden = true; }
    catalogue.slice(0, 18).forEach(async (item) => {
      const detail = await detailsFor(item);
      if (!detail?.episodes?.length) return;
      item.episodeCount = detail.episodes.length;
      catalogueRoot.querySelectorAll('[data-count-for]').forEach((el) => { if (el.dataset.countFor === item.id) el.textContent = countLabel(item); });
      if (!feature.hidden && feature.querySelector('[data-feature-index]')?.dataset.featureIndex === String(catalogue.indexOf(item))) renderFeature(item);
    });
  }
  async function fetchQuery(query) {
    const data = await api('/api/shorts?q=' + encodeURIComponent(query) + '&page=1');
    return (Array.isArray(data.results) ? data.results : []).filter(item => /wefeedshort:/i.test(String(item.id || '')));
  }
  async function loadCatalogue() {
    catalogueRoot.innerHTML = '<div class="loading compact"><i></i><span>Loading real short dramas…</span></div>';
    const batches = await Promise.allSettled(queries.map(fetchQuery));
    const seen = new Set();
    catalogue = batches.flatMap((result) => result.status === 'fulfilled' ? result.value : []).filter((item) => { if (!item?.id || seen.has(item.id)) return false; seen.add(item.id); return true; });
    renderCatalogue([['New Arrivals', catalogue.slice(0, 8), 'Fresh from WeFeed'], ['Top Searches', catalogue.slice(8, 20), 'Popular stories']], false);
  }
  async function searchShorts(query) {
    input.value = query;
    catalogueRoot.innerHTML = '<div class="loading compact"><i></i><span>Searching the live catalogue…</span></div>';
    try {
      const rows = await fetchQuery(query), seen = new Set();
      catalogue = rows.filter((item) => { if (seen.has(item.id)) return false; seen.add(item.id); return true; });
      renderCatalogue([[`Search results for “${query}”`, catalogue, 'Real WeFeed titles']], true);
    } catch (error) { catalogueRoot.innerHTML = '<div class="notice error"><strong>Catalogue unavailable</strong><span>' + esc(error?.message || String(error)) + '</span></div>'; }
  }
  async function playShort(index, preferredEpisode = 0) {
    const item = catalogue[index]; if (!item) return;
    const run = ++generation; activePlayer?.destroy(); activePlayer = null; activeTitle = { ...item, catalogueIndex: index }; episodes = []; episodeIndex = 0; feed.hidden = false; document.body.classList.add('shorts-playing'); stage.innerHTML = '<div class="shorts-loading"><i></i><span>Loading real episode…</span></div>'; counter.textContent = item.title;
    try { const detail = await detailsFor(item); if (run !== generation) return; if (!detail) throw new Error('Episode details are unavailable'); activeTitle = { ...detail, id: item.id, catalogueIndex: index }; episodes = Array.isArray(detail.episodes) ? detail.episodes.slice() : []; episodeIndex = Math.max(0, Math.min(preferredEpisode, Math.max(0, episodes.length - 1))); await loadEpisode(run); }
    catch (error) { if (run !== generation) return; stage.innerHTML = '<div class="shorts-player-error"><strong>Episode could not load</strong><p>' + esc(error?.message || String(error)) + '</p><button id="shorts-retry">Try again</button></div>'; document.getElementById('shorts-retry')?.addEventListener('click', () => playShort(index, episodeIndex)); }
  }
  async function loadEpisode(run = generation) {
    if (run !== generation || !activeTitle) return; activePlayer?.destroy(); activePlayer = null;
    const episode = episodes[episodeIndex] || null, episodeKey = episode?.key || undefined, title = activeTitle.title || 'Short drama', label = episode ? labelFor(episode, episodeIndex) : 'Episode 1';
    stage.innerHTML = '<div class="shorts-feed-title"><b>' + esc(title) + '</b><span>' + esc(label) + '</span></div><div class="shorts-player-host" id="shorts-player-host"></div><div class="shorts-player-loading" id="shorts-player-loading">Resolving episode…</div>';
    counter.textContent = (activeTitle.catalogueIndex + 1) + '/' + catalogue.length + ' · ' + (episodes.length ? (episodeIndex + 1) + '/' + episodes.length : 'Episode'); document.getElementById('shorts-prev').disabled = activeTitle.catalogueIndex === 0 && episodeIndex === 0; document.getElementById('shorts-next').disabled = activeTitle.catalogueIndex === catalogue.length - 1 && episodeIndex >= Math.max(0, episodes.length - 1);
    try { const resolved = await resolveStream(activeTitle.id, episodeKey); if (run !== generation) return; document.getElementById('shorts-player-loading')?.remove(); activePlayer = mountPlayer(document.getElementById('shorts-player-host'), { src: resolved.stream, title: title + ' · ' + label, kind: resolved.kind, allowShortMedia: true, tracks: (resolved.subtitles || []).map(s => ({ src: s.src, label: s.label, srclang: subtitleCode(s.lang) })), qualities: resolved.resolutions || [], selectedQuality: resolved.selectedResolution }); activePlayer.video.addEventListener('ended', nextEpisode, { once: true }); }
    catch (error) { if (run !== generation) return; document.getElementById('shorts-player-loading')?.remove(); const host = document.getElementById('shorts-player-host'); if (host) host.innerHTML = '<div class="shorts-player-error"><strong>No playable stream was returned for this episode</strong><p>' + esc(error?.message || String(error)) + '</p><button id="shorts-retry">Retry episode</button></div>'; document.getElementById('shorts-retry')?.addEventListener('click', () => { const nextRun = ++generation; loadEpisode(nextRun); }); }
  }
  async function nextEpisode() { if (!activeTitle) return; if (episodeIndex + 1 < episodes.length) { episodeIndex++; await loadEpisode(++generation); return; } if (activeTitle.catalogueIndex + 1 < catalogue.length) { await playShort(activeTitle.catalogueIndex + 1); return; } counter.textContent = 'End of available catalogue'; }
  async function previousEpisode() { if (!activeTitle) return; if (episodeIndex > 0) { episodeIndex--; await loadEpisode(++generation); } else if (activeTitle.catalogueIndex > 0) await playShort(activeTitle.catalogueIndex - 1); }
  form.addEventListener('submit', async (event) => { event.preventDefault(); const query = input.value.trim(); if (query) await searchShorts(query); });
  document.getElementById('shorts-close').addEventListener('click', closeFeed); document.getElementById('shorts-next').addEventListener('click', nextEpisode); document.getElementById('shorts-prev').addEventListener('click', previousEpisode);
  feed.addEventListener('touchstart', event => { touchY = event.changedTouches[0]?.clientY ?? null; }, { passive: true }); feed.addEventListener('touchend', event => { if (touchY === null) return; const delta = touchY - (event.changedTouches[0]?.clientY ?? touchY); touchY = null; if (Math.abs(delta) > 45) (delta > 0 ? nextEpisode() : previousEpisode)(); }, { passive: true }); feed.addEventListener('wheel', event => { if (Math.abs(event.deltaY) > 25) (event.deltaY > 0 ? nextEpisode() : previousEpisode)(); }, { passive: true }); feed.addEventListener('keydown', event => { if (event.key === 'ArrowDown') { event.preventDefault(); nextEpisode(); } if (event.key === 'ArrowUp') { event.preventDefault(); previousEpisode(); } if (event.key === 'Escape') closeFeed(); });
  await loadCatalogue();
}
function route() {
  activeShortsFeed?.();
  activeShortsFeed = null;
  app.onclick = null;
  stopPlayer();
  document.querySelector('.sheet-backdrop')?.remove();
  const cleanTitle = /^\/title\/(.+)$/.exec(location.pathname);
  if (cleanTitle && !location.hash) return titlePage(decodeURIComponent(cleanTitle[1]));
  if (location.pathname === '/about' && !location.hash) { checkUpstreamUpdate(); return aboutPage(); }
  const [segment, rawTail = ''] = location.hash.replace(/^#\//, '').split('/');
  if (segment === 'title') return titlePage(decodeURIComponent(rawTail));
  if (segment === 'live') return; // web/live.js owns the Live Match Center route
  if (segment === 'music') return musicPage();
  if (segment === 'radio') return radioPage();
  if (segment === 'podcast') return podcastPage();
  if (segment === 'news') return newsPage(rawTail ? decodeURIComponent(rawTail) : '');
  if (segment === 'watch') { const [rawId, query] = rawTail.split('?'); return watchPage(decodeURIComponent(rawId), new URLSearchParams(query).get('ep')); }
  if (segment === 'downloads') return downloadsPage();
  if (segment === 'shorts') return shortsPage();
  if (segment === 'about') { checkUpstreamUpdate(); return aboutPage(); }
  home();
}

addEventListener('hashchange', route);
route();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
loadDownloads();
setInterval(syncDownloads, 20000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncDownloads(); });
addEventListener('online', maybeRecommend);
setTimeout(maybeRecommend, 2500);
