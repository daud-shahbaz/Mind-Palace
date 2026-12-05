import { createClient } from '@supabase/supabase-js';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { inject } from '@vercel/analytics';
import { initAdmin } from './admin/index.js';

inject();

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const configured = Boolean(SUPABASE_URL && SUPABASE_KEY && !SUPABASE_URL.includes('YOUR_') && !SUPABASE_KEY.includes('YOUR_'));
const supabase = configured ? createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true }
}) : null;

const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];
const toast = $('#toast');
let session = null, profile = null, categories = [], articles = [], filter = 'All', searchTerm = '', sortBy = 'newest', writerFilter = 'all';
let signupMode = false, quoteItems = [], quoteTimer = null, lastQuoteId = null, decisionActions = null, authReady = false;

function notify(message) {
  toast.textContent = message; toast.classList.add('show');
  clearTimeout(notify.timer); notify.timer = setTimeout(()=>toast.classList.remove('show'), 5000);
}
function explainDbError(error, fallback='The operation could not be completed.') {
  const message=error?.message||fallback;
  if(error?.code==='23505') return 'This entry already exists. Check for a duplicate name or title.';
  if(error?.code==='23514') return `Some fields do not meet the database requirements. ${message}`;
  if(error?.code==='42501'||/row-level security|permission denied/i.test(message)) return 'Your account does not have permission for this action. Check that you are signed in with the correct role.';
  if(error?.code==='23503') return 'The selected category or related record no longer exists. Refresh and try again.';
  return message;
}
function esc(v='') {
  return String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function openModal(id) { const el=$(`#${id}`); el.classList.add('open'); el.setAttribute('aria-hidden','false'); document.body.style.overflow='hidden'; }
function closeModal(id) { const el=$(`#${id}`); if(!el) return; el.classList.remove('open'); el.setAttribute('aria-hidden','true'); document.body.style.overflow=''; }
function showDecision({title,message,primaryLabel='Confirm',secondaryLabel='',onPrimary,onSecondary}) {
  $('#decisionTitle').textContent=title; $('#decisionMessage').textContent=message;
  $('#decisionPrimary').textContent=primaryLabel; $('#decisionSecondary').textContent=secondaryLabel||'';
  $('#decisionSecondary').hidden=!secondaryLabel; decisionActions={primary:onPrimary,secondary:onSecondary}; openModal('decisionModal');
}
async function runDecision(which) { const fn=decisionActions?.[which]; decisionActions=null; closeModal('decisionModal'); if(fn) await fn(); }
function formatDate(value) { return new Date(value).toLocaleDateString(undefined,{month:'short',day:'2-digit',year:'numeric'}); }
function readTime(content='') { return `${Math.max(1,Math.ceil(content.trim().split(/\s+/).length/220))} min read`; }
function categoryName(a) { return a.categories?.name || 'Uncategorized'; }
function categoryStyle(name) {
  if (/deep learning/i.test(name)) return 'neural';
  if (/philosophy/i.test(name)) return 'philosophy';
  if (/math/i.test(name)) return 'math';
  if (/computer/i.test(name)) return 'systems';
  return 'ai';
}
function glyph(name) { return ({'Artificial Intelligence':'✳','Deep Learning':'◉','Philosophy':'◇','Mathematics':'∑','Computer Science':'⌘'})[name] || '✧'; }
function cover(a, large=false) {
  if (a.cover_image_url) return `<div class="feature-visual" style="background-image:url('${esc(a.cover_image_url)}');background-size:cover;background-position:center"></div>`;
  return `<div class="feature-visual ${categoryStyle(categoryName(a))}"><span class="visual-glyph">${glyph(categoryName(a))}</span><span class="visual-label">MIND PALACE</span></div>`;
}
const PAGE_SIZE=8;
let loaded=false, loadFailed=false, visibleCount=PAGE_SIZE, route={name:'home'}, currentPage='home';

/* ---------- URL helpers ---------- */
const writerKey=a=>a.author?.username||a.author_id||'';
const articleUrl=a=>`/article/${encodeURIComponent(a.slug)}`;
const topicUrl=c=>`/topics/${encodeURIComponent(c.slug)}`;
const writerUrl=w=>`/writers/${encodeURIComponent(w.key)}`;
function initials(name='') { return name.trim().split(/\s+/).slice(0,2).map(p=>p[0]?.toUpperCase()||'').join('')||'M'; }
function avatar(w,size='') {
  return w.avatar_url
    ? `<img class="avatar ${size}" src="${esc(w.avatar_url)}" alt="" loading="lazy" />`
    : `<span class="avatar ${size}" aria-hidden="true">${esc(initials(w.name))}</span>`;
}
function topicIconClass(name) {
  const s=categoryStyle(name);
  return s==='systems'?'cs':s==='philosophy'?'ph':s==='neural'?'dl':s==='math'?'ma':'ai';
}
function statusBox() {
  if(!configured) return '<div class="empty-state">Supabase is not configured. Check the local .env file.</div>';
  if(loadFailed) return '<div class="empty-state">Could not load articles. Check your connection and refresh.</div>';
  return '<div class="empty-state">Loading…</div>';
}

/* ---------- cards ---------- */
function featuredCard(a) {
  return `<article class="feature-card" data-open="${a.id}" tabindex="0" role="button">${cover(a)}<div class="feature-body"><span class="category-tag">${esc(categoryName(a))}</span><h3><a href="${articleUrl(a)}">${esc(a.title)}</a></h3><p>${esc(a.excerpt||'')}</p><div class="article-byline"><span>By <b>${esc(a.author?.full_name||'Mind Palace')}</b></span><span>${readTime(a.content||'')}</span></div></div></article>`;
}
function rowCard(a) {
  const name=categoryName(a);
  return `<article class="article-row" data-open="${a.id}" tabindex="0" role="button"><div class="article-thumb ${categoryStyle(name)}">${glyph(name)}</div><div class="article-info"><span class="category-tag">${esc(name)}</span><h3><a href="${articleUrl(a)}">${esc(a.title)}</a></h3><p>${esc(a.excerpt||'')}</p><button type="button" class="writer-link" data-writer="${esc(writerKey(a))}">By ${esc(a.author?.full_name||'Mind Palace')}</button></div><div class="row-meta"><span>${formatDate(a.published_at||a.created_at)}</span><span>${readTime(a.content||'')}</span><span class="read-arrow">↗</span></div></article>`;
}
function topicCard(c) {
  const n=articles.filter(a=>a.category_id===c.id).length;
  return `<a class="topic-card" href="${topicUrl(c)}" data-topic="${esc(c.name)}"><span class="topic-icon topic-${topicIconClass(c.name)}">${glyph(c.name)}</span><h3>${esc(c.name)}</h3><p>${esc(c.description||'Explore articles and ideas.')}</p><span class="topic-count">${loaded?`${n} article${n===1?'':'s'}`:''} <i>↗</i></span></a>`;
}
function writerCard(w) {
  return `<a class="writer-card" href="${writerUrl(w)}">${avatar(w,'lg')}<div class="writer-card-body"><h3>${esc(w.name)}</h3><span class="topic-count">${w.count} article${w.count===1?'':'s'}</span>${w.bio?`<p>${esc(w.bio)}</p>`:''}<small>Latest: ${esc(w.latest.title)}</small></div></a>`;
}

/* ---------- sidebar / lists ---------- */
function renderTopics() {
  const target=$('.topic-list');
  if (target) target.innerHTML=categories.map(c=>`<a class="topic-row" href="${topicUrl(c)}" data-topic="${esc(c.name)}"><span class="topic-icon topic-${topicIconClass(c.name)}">${glyph(c.name)}</span><span><b>${esc(c.name)}</b><small>Explore articles and ideas</small></span><i>↗</i></a>`).join('');
  const nav=$('.topic-nav');
  if(nav) nav.innerHTML=categories.map(c=>`<a class="nav-link topic-link" href="${topicUrl(c)}" data-topic="${esc(c.name)}"><span class="topic-dot dot-blue"></span>${esc(c.name)}</a>`).join('');
  const railCount=$('#railCategoryCount'); if(railCount) railCount.textContent=String(categories.length).padStart(2,'0');
}
function renderCategories() {
  const select=$('#editorCategory');
  const previous=select?.value||'';
  const pitchSelect=$('#pitchCategory');
  if(pitchSelect) { pitchSelect.innerHTML=categories.length ? `<option value="">Choose a category</option>${categories.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}` : '<option value="">No categories available</option>'; pitchSelect.disabled=categories.length===0; }
  if(!select) return;
  select.innerHTML=categories.length
    ? `<option value="">Choose a category</option>${categories.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}`
    : '<option value="">No categories available</option>';
  select.disabled=categories.length===0;
  if(previous && categories.some(c=>c.id===previous)) select.value=previous;
  const count=$('#categoryCount'); if(count) count.textContent=String(categories.length).padStart(2,'0');
}

/* ---------- feed state ---------- */
const dateOf=a=>new Date(a.published_at||a.created_at||0).getTime();
const wordsOf=a=>(a.content||'').trim().split(/\s+/).filter(Boolean).length;
const writerOf=a=>(a.author?.full_name||'Mind Palace').toLowerCase();
const sorters={
  newest:(a,b)=>dateOf(b)-dateOf(a),
  oldest:(a,b)=>dateOf(a)-dateOf(b),
  title:(a,b)=>a.title.localeCompare(b.title,undefined,{sensitivity:'base'}),
  writer:(a,b)=>writerOf(a).localeCompare(writerOf(b))||dateOf(b)-dateOf(a),
  longest:(a,b)=>wordsOf(b)-wordsOf(a),
  shortest:(a,b)=>wordsOf(a)-wordsOf(b)
};
function writerList() {
  const map=new Map();
  for(const a of articles){
    if(!a.author_id) continue;
    const w=map.get(a.author_id)||{id:a.author_id,key:writerKey(a),name:a.author?.full_name||'Mind Palace',bio:a.author?.bio||'',avatar_url:a.author?.avatar_url||'',count:0,latest:a};
    w.count++; if(dateOf(a)>dateOf(w.latest)) w.latest=a;
    map.set(a.author_id,w);
  }
  return [...map.values()].sort((x,y)=>x.name.localeCompare(y.name,undefined,{sensitivity:'base'}));
}
function parseRoute() {
  const segs=location.pathname.split('/').filter(Boolean).map(s=>{try{return decodeURIComponent(s);}catch{return s;}});
  const q=new URLSearchParams(location.search);
  if(!segs.length) return {name:'home'};
  const [a,b]=segs;
  if(a==='admin') return {name:'admin'};
  if(segs.length===1&&a==='articles') return {name:'articles',q};
  if(a==='topics'&&segs.length<=2) return b?{name:'articles',topic:b,q}:{name:'topics'};
  if(a==='writers'&&segs.length<=2) return b?{name:'articles',writer:b,q}:{name:'writers'};
  if(a==='article'&&segs.length===2) return {name:'article',slug:b};
  if(segs.length===1&&a==='about') return {name:'about'};
  return {name:'notfound'};
}
function readFeedFromRoute(r) {
  const q=r.q||new URLSearchParams();
  filter='All'; writerFilter='all'; sortBy='newest'; searchTerm=(q.get('q')||'').trim(); visibleCount=PAGE_SIZE;
  const topicKey=r.topic||q.get('topic');
  if(topicKey){ const c=categories.find(x=>x.slug===topicKey); if(c) filter=c.name; }
  const wKey=r.writer||q.get('writer');
  if(wKey){ const w=writerList().find(x=>x.key===wKey||x.id===wKey); if(w) writerFilter=w.id; }
  if(sorters[q.get('sort')]) sortBy=q.get('sort');
}
function feedUrl() {
  const cat=categories.find(c=>c.name===filter);
  const w=writerFilter!=='all'?writerList().find(x=>x.id===writerFilter):null;
  const p=new URLSearchParams();
  let path='/articles';
  if(cat&&!w) path=topicUrl(cat);
  else if(w&&!cat) path=writerUrl(w);
  else { if(cat) p.set('topic',cat.slug); if(w) p.set('writer',w.key); }
  if(sortBy!=='newest') p.set('sort',sortBy);
  if(searchTerm) p.set('q',searchTerm);
  const qs=p.toString();
  return path+(qs?`?${qs}`:'');
}
function applyFeedState() {
  visibleCount=PAGE_SIZE;
  history.replaceState(null,'',feedUrl());
  render();
}

/* ---------- navigation ---------- */
function go(url,{replace=false}={}) {
  if(url===location.pathname+location.search){ window.scrollTo(0,0); return; }
  history[replace?'replaceState':'pushState'](null,'',url);
  renderRoute({scroll:true});
}
function setMeta(title,description,path) {
  document.title=title;
  const set=(sel,val)=>{const el=$(sel); if(el&&val) el.setAttribute('content',val);};
  set('meta[name="description"]',description); set('meta[property="og:title"]',title); set('meta[property="og:description"]',description);
  set('meta[name="twitter:title"]',title); set('meta[name="twitter:description"]',description);
  if(path) set('meta[property="og:url"]',location.origin+path);
}
function renderRoute({scroll=false}={}) {
  route=parseRoute();
  if(route.name==='admin'){
    currentPage='admin'; document.body.classList.add('admin-mode'); admin.render();
    if(scroll) window.scrollTo(0,0);
    return;
  }
  document.body.classList.remove('admin-mode'); admin.leave();
  let name=route.name;
  if(loaded){
    if(name==='article'&&!articles.some(a=>a.slug===route.slug)) name='notfound';
    if(name==='articles'){
      if(route.topic&&!categories.some(c=>c.slug===route.topic)) name='notfound';
      else if(route.writer&&!writerList().some(w=>w.key===route.writer||w.id===route.writer)) name='notfound';
      else readFeedFromRoute(route);
    }
  } else if(name==='articles') {
    searchTerm=(route.q?.get('q')||'').trim();
  }
  if(name!=='articles') searchTerm='';
  currentPage=name;
  const input=$('#globalSearch');
  if(input&&input.value.trim()!==searchTerm) input.value=searchTerm;
  $$('.page').forEach(p=>{p.hidden=p.dataset.page!==name;});
  render();
  if(scroll) window.scrollTo(0,0);
}

/* ---------- page renderers ---------- */
function render() {
  if(currentPage==='admin') return;
  const count=$('#articleCount'); if(count) count.textContent=loaded?String(articles.length).padStart(2,'0'):'-';
  const categoryCount=$('#categoryCount'); if(categoryCount) categoryCount.textContent=String(categories.length).padStart(2,'0');
  renderTopics();
  const renderers={home:renderHome,articles:renderFeedPage,topics:renderTopicsPage,writers:renderWritersPage,article:renderArticlePage,about:renderAbout,notfound:renderNotFound};
  (renderers[currentPage]||renderHome)();
  const navKey=currentPage==='article'?'articles':currentPage==='articles'?(writerFilter!=='all'&&filter==='All'?'writers':filter!=='All'&&writerFilter==='all'?'topics':'articles'):currentPage;
  $$('[data-nav]').forEach(a=>a.classList.toggle('active',a.dataset.nav===navKey));
  $$('.topic-link').forEach(a=>a.classList.toggle('active',currentPage==='articles'&&a.dataset.topic===filter&&writerFilter==='all'));
}
function renderHome() {
  setMeta('Mind Palace - by RLABS','A place for ideas worth keeping.','/');
  $('#pageName').textContent='Home';
  if(!loaded){ $('#featuredGrid').innerHTML=statusBox(); $('#latestPreview').innerHTML=statusBox(); }
  else {
    const featured=articles.filter(a=>a.is_featured).sort((a,b)=>new Date(b.featured_at||b.published_at||0)-new Date(a.featured_at||a.published_at||0)).slice(0,3);
    $('#featuredGrid').innerHTML=featured.length?featured.map(featuredCard).join(''):'<div class="empty-state">No featured articles yet. Check back soon.</div>';
    const latest=[...articles].sort(sorters.newest).slice(0,5);
    $('#latestPreview').innerHTML=latest.length?latest.map(rowCard).join(''):'<div class="empty-state">No articles published yet.</div>';
  }
  $('#homeTopics').innerHTML=categories.map(topicCard).join('');
}
function renderFeedPage() {
  const cat=categories.find(c=>c.name===filter);
  const w=writerFilter!=='all'?writerList().find(x=>x.id===writerFilter):null;
  let heading='All articles', crumb='Articles';
  let header='<div class="eyebrow">THE ARCHIVE</div><h1>All articles</h1><p>Everything published in the Palace. Search, filter and sort to find your next read.</p>';
  if(w&&!cat){
    heading=crumb=w.name;
    header=`<div class="writer-header">${avatar(w,'xl')}<div><div class="eyebrow">WRITER</div><h1>${esc(w.name)}</h1>${w.bio?`<p>${esc(w.bio)}</p>`:''}<span class="topic-count">${w.count} article${w.count===1?'':'s'} published</span></div></div>`;
  } else if(cat&&!w){
    heading=crumb=cat.name;
    header=`<div class="eyebrow">TOPIC</div><h1>${esc(cat.name)}</h1><p>${esc(cat.description||'Articles and ideas in this topic.')}</p>`;
  } else if(cat&&w){
    heading=`${cat.name} by ${w.name}`; crumb='Articles';
  }
  setMeta(`${heading} - Mind Palace`,'Browse, search and sort articles from the Mind Palace.',location.pathname);
  $('#pageName').textContent=crumb;
  $('#feedHeader').innerHTML=header;
  $('#categoryFilters').innerHTML=`<button class="filter-chip ${filter==='All'?'selected':''}" data-filter="All">All</button>${categories.map(c=>`<button class="filter-chip ${filter===c.name?'selected':''}" data-filter="${esc(c.name)}">${esc(c.name)}</button>`).join('')}`;
  const writers=writerList();
  const select=$('#writerSelect');
  select.innerHTML=`<option value="all">All writers</option>${writers.map(x=>`<option value="${esc(x.id)}">${esc(x.name)} (${x.count})</option>`).join('')}`;
  select.value=writerFilter;
  $('#sortSelect').value=sortBy;
  if(!loaded){ $('#articleList').innerHTML=statusBox(); $('#resultSummary').textContent=''; $('#loadMore').hidden=true; $('#clearFilters').hidden=true; return; }
  const terms=searchTerm.toLowerCase().split(/\s+/).filter(Boolean);
  const filtered=articles.filter(a=>{
    const haystack=[a.title,a.excerpt,categoryName(a),a.author?.full_name,a.content].join(' ').toLowerCase();
    return (filter==='All'||categoryName(a)===filter)
      && (writerFilter==='all'||a.author_id===writerFilter)
      && terms.every(t=>haystack.includes(t));
  }).sort(sorters[sortBy]||sorters.newest);
  const shown=filtered.slice(0,visibleCount);
  $('#articleList').innerHTML=shown.length?shown.map(rowCard).join(''):'<div class="empty-state">No articles found. Try another search or topic.</div>';
  $('#resultSummary').textContent=filtered.length===articles.length?`${articles.length} article${articles.length===1?'':'s'}`:`${filtered.length} of ${articles.length} articles`;
  $('#clearFilters').hidden=!(filter!=='All'||writerFilter!=='all'||searchTerm||sortBy!=='newest');
  const more=$('#loadMore'); more.hidden=filtered.length<=visibleCount;
  more.textContent=`Show more (${filtered.length-visibleCount} remaining)`;
}
function renderTopicsPage() {
  setMeta('Topics - Mind Palace','Browse the Palace by topic.','/topics');
  $('#pageName').textContent='Topics';
  $('#topicGrid').innerHTML=categories.length?categories.map(topicCard).join(''):'<div class="empty-state">No topics yet.</div>';
}
function renderWritersPage() {
  setMeta('Writers - Mind Palace','The people behind the Palace.','/writers');
  $('#pageName').textContent='Writers';
  if(!loaded){ $('#writerGrid').innerHTML=statusBox(); return; }
  const writers=writerList();
  $('#writerGrid').innerHTML=writers.length?writers.map(writerCard).join(''):'<div class="empty-state">No writers have published yet.</div>';
}
function renderArticlePage() {
  const el=$('#articleView');
  if(!loaded){ el.innerHTML=statusBox(); $('#pageName').textContent='Article'; return; }
  const a=articles.find(x=>x.slug===route.slug); if(!a) return;
  const cat=categories.find(c=>c.id===a.category_id);
  const w=writerList().find(x=>x.id===a.author_id);
  const rendered=DOMPurify.sanitize(marked.parse(a.content||''));
  const sameCat=articles.filter(x=>x.id!==a.id&&x.category_id===a.category_id).sort(sorters.newest).slice(0,3);
  const sameWriter=articles.filter(x=>x.id!==a.id&&x.author_id===a.author_id&&!sameCat.includes(x)).sort(sorters.newest).slice(0,3);
  setMeta(`${a.title} - Mind Palace`,a.excerpt||'Read on Mind Palace.',articleUrl(a));
  $('#pageName').textContent='Article';
  el.innerHTML=`<a class="back-link" href="/articles">← All articles</a>
    <article class="article-page">
      ${cat?`<a class="reader-category" href="${topicUrl(cat)}">${esc(cat.name.toUpperCase())}</a>`:`<span class="reader-category">${esc(categoryName(a).toUpperCase())}</span>`}
      <h1>${esc(a.title)}</h1>
      ${a.excerpt?`<p class="reader-deck">${esc(a.excerpt)}</p>`:''}
      <div class="reader-meta"><span>By <a class="inline-link" href="${w?writerUrl(w):'/writers'}"><b>${esc(a.author?.full_name||'Mind Palace')}</b></a> · ${formatDate(a.published_at||a.created_at)} · ${readTime(a.content||'')}</span><button type="button" class="outline-button" data-share>Copy link</button></div>
      ${a.cover_image_url?`<img class="article-cover" src="${esc(a.cover_image_url)}" alt="" />`:''}
      <div class="reader-content markdown-body">${rendered}</div>
      ${w?`<div class="author-box">${avatar(w,'lg')}<div><div class="eyebrow">WRITTEN BY</div><h3>${esc(w.name)}</h3>${w.bio?`<p>${esc(w.bio)}</p>`:''}<a class="inline-link" href="${writerUrl(w)}">View all ${w.count} article${w.count===1?'':'s'} ↗</a></div></div>`:''}
    </article>
    ${sameCat.length?`<section class="section-block"><div class="section-heading"><div><div class="eyebrow">KEEP READING</div><h2>More in ${esc(categoryName(a))}</h2></div></div><div class="article-list">${sameCat.map(rowCard).join('')}</div></section>`:''}
    ${sameWriter.length?`<section class="section-block"><div class="section-heading"><div><div class="eyebrow">SAME WRITER</div><h2>More from ${esc(a.author?.full_name||'this writer')}</h2></div></div><div class="article-list">${sameWriter.map(rowCard).join('')}</div></section>`:''}`;
}
function renderAbout() {
  setMeta('About - Mind Palace','About Mind Palace by RLABS.','/about');
  $('#pageName').textContent='About';
}
function renderNotFound() {
  setMeta('Page not found - Mind Palace','',location.pathname);
  $('#pageName').textContent='Not found';
}

async function loadQuotes() {
  const {data,error}=await supabase.from('quotes').select('id,text,attribution,source').eq('is_active',true);
  if(error) { console.error('Could not load quotes:', error); quoteItems=[]; showNextQuote(); return; }
  quoteItems=data||[];
  showNextQuote();
  if(quoteTimer) clearInterval(quoteTimer);
  if(quoteItems.length>1) quoteTimer=setInterval(showNextQuote,12000);
}
function showNextQuote() {
  const band=$('.quote-band');
  if(!band) return;
  if(!quoteItems.length) { band.hidden=true; return; }
  band.hidden=false;
  const choices=quoteItems.filter(q=>q.id!==lastQuoteId);
  const quote=(choices.length?choices:quoteItems)[Math.floor(Math.random()*(choices.length||quoteItems.length))];
  lastQuoteId=quote.id;
  const textNode=$('#dailyQuote',band), creditNode=$('#quoteCredit',band), sourceNode=$('#quoteSource',band);
  if(textNode) textNode.textContent=quote.text;
  if(creditNode) creditNode.textContent=`— ${quote.attribution}`;
  if(sourceNode) sourceNode.textContent=quote.source||'';
}
async function loadCategories() {
  const {data,error}=await supabase.from('categories')
    .select('id,name,slug,description,sort_order')
    .order('sort_order',{ascending:true}).order('name',{ascending:true});
  if(error) throw new Error(`Could not load categories: ${error.message}`);
  categories=data||[];
  renderTopics();
  renderCategories();
  return categories;
}
async function loadPublicContent() {
  if (!configured) { render(); return; }
  // Categories load separately so an article-feed error never empties editor dropdowns.
  await loadCategories();
  const posts=await supabase.from('articles').select('id,title,slug,excerpt,content,cover_image_url,published_at,created_at,is_featured,featured_at,category_id,author_id,categories(name),author:profiles!articles_author_id_fkey(full_name,username,bio,avatar_url)').eq('status','published').order('published_at',{ascending:false});
  if(posts.error) throw new Error(`Could not load articles: ${posts.error.message}`);
  articles=posts.data||[];
  loaded=true;
  renderRoute();
}
async function loadProfile(user) {
  if (!user) { profile=null; return; }
  const {data,error}=await supabase.from('profiles').select('id,full_name,username,avatar_url,role,contributor_status,bio').eq('id',user.id).single();
  if(error) throw error;
  profile=data;
}
function updateAccountUI() {
  const button=$('#authButton');
  if(!session){button.textContent='Sign in';$('#adminPortalButton').hidden=true;$('#topWrite').disabled=true;$('#topWrite').textContent='＋ Write an article';return;}
  button.textContent='My workspace';
  button.setAttribute('aria-label','Open your Mind Palace workspace');
  $('#adminPortalButton').hidden=!['editor','admin'].includes(profile?.role);
  $('#topWrite').disabled=false;
  $('#topWrite').innerHTML=profile && ['contributor','editor','admin'].includes(profile.role) ? '＋ Write an article' : '＋ Become a contributor';
  const contributeLabel=profile && ['contributor','editor','admin'].includes(profile.role) ? 'Write an article' : 'Become a contributor';
  ['#contributeHero','#footerContribute'].forEach(sel=>{const el=$(sel); if(el) el.textContent=contributeLabel;});
}
async function refreshSession() {
  if(!configured) return;
  const {data}=await supabase.auth.getSession(); session=data.session;
  await loadProfile(session?.user); updateAccountUI();
}
function showAuth() {
  signupMode=false; $('#authHeading').innerHTML='Welcome<br><em>back.</em>';
  $('#authIntro').textContent='Sign in to write, save drafts and manage your contributions.';
  $('#nameField').hidden=true; $('#authSubmit').textContent='Sign in';
  $('#authSwitch').textContent='New here? Create an account'; $('#authMessage').hidden=true; $('#authForm').hidden=false;
  openModal('authModal');
}
async function authSubmit(e) {
  e.preventDefault();
  const fd=new FormData(e.currentTarget), email=fd.get('email'), password=fd.get('password');
  try {
    $('#authSubmit').disabled=true;
    if(signupMode) {
      const {data,error}=await supabase.auth.signUp({email,password,options:{data:{full_name:fd.get('full_name')}}});
      if(error) throw error;
      if(data.session) { session=data.session; await loadProfile(session.user); updateAccountUI(); closeModal('authModal'); notify('Account created.'); }
      else { $('#authForm').hidden=true; $('#authMessage').hidden=false; $('#authMessage').innerHTML='<span>✓</span><h3>Check your email.</h3><p>Confirm your email address, then sign in.</p>'; }
    } else {
      const {data,error}=await supabase.auth.signInWithPassword({email,password}); if(error) throw error;
      session=data.session; await loadProfile(session.user); updateAccountUI(); closeModal('authModal'); notify('Signed in.');
    }
  } catch(err) { notify(err.message||'Authentication failed.'); }
  finally { $('#authSubmit').disabled=false; }
}
async function signOut() {
  const {error}=await supabase.auth.signOut(); if(error) return notify(error.message);
  session=null;profile=null;updateAccountUI();notify('Signed out.');
}
function openArticle(id) {
  const a=articles.find(x=>x.id===id); if(a) go(articleUrl(a));
}
function openEditor(article=null) {
  if(!session) return showAuth();
  if(!profile || !['contributor','editor','admin'].includes(profile.role)) {
    notify('Your account needs contributor approval before you can write.');
    return openContributorApplication();
  }
  if(!categories.length) { notify('No categories are available. An administrator must add one first.'); return; }
  const form=$('#editorForm'); form.reset();
  form.elements.id.value=article?.id||'';
  form.elements.title.value=article?.title||'';
  form.elements.excerpt.value=article?.excerpt||'';
  form.elements.category_id.value=article?.category_id||categories[0]?.id||'';
  form.elements.content.value=article?.content||'';
  $('#editorHeading').innerHTML=article?'Edit your<br><em>article.</em>':'Write for the<br><em>Palace.</em>';
  openModal('editorModal');
}
async function saveArticle(submitForReview) {
  const form=$('#editorForm'), fd=new FormData(form), id=fd.get('id');
  const payload={title:String(fd.get('title')||'').trim(),slug:slugify(String(fd.get('title')||'')),excerpt:String(fd.get('excerpt')||'').trim(),category_id:fd.get('category_id'),content:String(fd.get('content')||''),status:submitForReview?'pending':'draft'};
  if(!payload.category_id || !categories.some(c=>c.id===payload.category_id)) return notify('Choose a valid category before saving.');
  if(payload.title.length<1 || payload.title.length>180) return notify('Article title must be between 1 and 180 characters.');
  if(payload.excerpt.length<1 || payload.excerpt.length>300) return notify('Subtitle / excerpt must be between 1 and 300 characters.');
  if(!payload.content.trim()) return notify('Article body cannot be empty.');
  try {
    const file=fd.get('cover');
    if(file?.size) {
      if(file.size>5*1024*1024) throw new Error('Cover image must be smaller than 5 MB.');
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Use JPG, PNG or WebP images.');
      const path=`${session.user.id}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;
      const {error:uploadError}=await supabase.storage.from('article-covers').upload(path,file,{upsert:false,contentType:file.type});
      if(uploadError) throw uploadError;
      payload.cover_image_url=supabase.storage.from('article-covers').getPublicUrl(path).data.publicUrl;
    }
    let result;
    if(id) result=await supabase.from('articles').update(payload).eq('id',id).select().single();
    else result=await supabase.from('articles').insert({...payload,author_id:session.user.id}).select().single();
    if(result.error) throw result.error;
    closeModal('editorModal'); await loadMyArticles(); notify(submitForReview?'Submitted for editorial review.':'Draft saved.');
  } catch(err) { notify(`Could not save article: ${explainDbError(err)}`); }
}
function slugify(s){return s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,170);}
async function loadMyArticles() {
  const {data,error}=await supabase.from('articles').select('id,title,status,created_at,category_id,categories(name),excerpt,content').eq('author_id',session.user.id).order('updated_at',{ascending:false});
  if(error) throw error; return data||[];
}
async function openDashboard() {
  if(!session) return showAuth();
  const posts=await loadMyArticles();
  const isEditor=['editor','admin'].includes(profile?.role);
  $('#dashboardEyebrow').textContent='YOUR WORKSPACE';
  $('#dashboardTitle').innerHTML='Your <em>dashboard.</em>';
  const feedbackResult=posts.length?await supabase.from('article_review_feedback').select('id,article_id,comments,created_at,reviewer:profiles!article_review_feedback_reviewer_id_fkey(full_name)').in('article_id',posts.map(p=>p.id)).order('created_at',{ascending:false}):{data:[],error:null};
  if(feedbackResult.error) throw feedbackResult.error;
  const feedbackByArticle=new Map();
  for(const item of feedbackResult.data||[]) if(!feedbackByArticle.has(item.article_id)) feedbackByArticle.set(item.article_id,item);
  let html=`<p class="form-intro">Signed in as ${esc(session.user.email)} · ${esc(profile?.role||'reader')}</p>
    <div class="author-actions"><button class="primary-button" id="newArticleBtn">＋ New article</button>${isEditor?'<a class="secondary-button" href="/admin">Open admin portal ↗</a>':''}<button class="secondary-button" id="signOutBtn">Sign out</button></div>
    <h3 style="font:700 14px Manrope;margin:22px 0 8px">Your articles</h3><div class="dashboard-list">${posts.length?posts.map(p=>{const fb=feedbackByArticle.get(p.id);const revisionRequested=p.status==='rejected'&&fb;return `<div class="dashboard-item"><div class="dashboard-item-main"><h4>${esc(p.title)}</h4><small>${esc(p.categories?.name||'Uncategorised')} · ${formatDate(p.created_at)}</small>${revisionRequested?`<div class="revision-feedback"><strong>EDITOR FEEDBACK · ${formatDate(fb.created_at)}</strong><p>${esc(fb.comments)}</p><small>By ${esc(fb.reviewer?.full_name||'Editorial team')}</small></div>`:''}</div><span class="status-pill ${revisionRequested?'status-revision':`status-${esc(p.status)}`} ">${revisionRequested?'Changes requested':esc(p.status)}</span><button data-edit="${p.id}">${revisionRequested?'Revise article':'Edit'}</button></div>`;}).join(''):'<div class="empty-state">You have not written anything yet.</div>'}</div>`;
  $('#dashboardContent').innerHTML=html; openModal('dashboardModal');
}
async function openContributorApplication() {
  if(!session) return showAuth();
  if(['contributor','editor','admin'].includes(profile?.role)) return openEditor();
  if(profile?.contributor_status==='pending') return notify('Your contributor application is already awaiting review.');
  $('#applicationForm').reset(); openModal('applicationModal');
}
async function submitContributorApplication(e) {
  e.preventDefault(); const reason=String(new FormData(e.currentTarget).get('reason')||'').trim();
  if(!reason) return notify('Please tell us why you want to contribute.');
  if(reason.length>3000) return notify('Your response must be no longer than 3000 characters.');
  const button=e.currentTarget.querySelector('button[type=submit]'); button.disabled=true;
  try { const {error}=await supabase.from('contributor_applications').insert({user_id:session.user.id,reason}); if(error)throw error; closeModal('applicationModal'); profile.contributor_status='pending'; notify('Contributor application submitted.'); }
  catch(err){notify(`Could not submit application: ${explainDbError(err)}`);} finally{button.disabled=false;}
}
async function handleClick(e) {
  const link=e.target.closest('a[href]');
  if(link&&e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey&&!link.target&&!link.hasAttribute('download')){
    const u=new URL(link.href,location.href);
    if(u.origin===location.origin&&!/\.[a-z0-9]+$/i.test(u.pathname)){ e.preventDefault(); $$('.modal-backdrop.open').forEach(m=>closeModal(m.id)); return go(u.pathname+u.search); }
  }
  const writer=e.target.closest('[data-writer]'); if(writer&&writer.dataset.writer) return go(`/writers/${encodeURIComponent(writer.dataset.writer)}`);
  const open=e.target.closest('[data-open]'); if(open) return openArticle(open.dataset.open);
  const close=e.target.closest('[data-close]'); if(close) return closeModal(close.dataset.close);
  const topic=e.target.closest('[data-topic]'); if(topic){const c=categories.find(x=>x.name===topic.dataset.topic); if(c) return go(topicUrl(c)); return;}
  const filterBtn=e.target.closest('[data-filter]'); if(filterBtn){filter=filterBtn.dataset.filter;return applyFeedState();}
  if(e.target.closest('[data-share]')){ try{await navigator.clipboard.writeText(location.href);notify('Link copied');}catch{notify('Could not copy the link.');} return; }
  if(e.target.closest('#loadMore')){visibleCount+=PAGE_SIZE;return render();}
  if(e.target.closest('#clearFilters')) return go('/articles');
  const edit=e.target.closest('[data-edit]'); if(edit){const posts=await loadMyArticles();const p=posts.find(x=>x.id===edit.dataset.edit);if(p){closeModal('dashboardModal');openEditor(p);}return;}
  if(e.target.closest('#newArticleBtn')){closeModal('dashboardModal');return openEditor();}
  if(e.target.closest('#signOutBtn'))return signOut();
  if(e.target.closest('#authButton')){if(session)return openDashboard();return showAuth();}
  if(e.target.closest('#topWrite, #sidebarWrite'))return openEditor();
  if(e.target.closest('.js-apply'))return openContributorApplication();
  if(e.target.closest('#contributeRail, .js-pitch'))return openPitchModal();
  if(e.target.classList.contains('modal-backdrop'))return closeModal(e.target.id);
}


function openPitchModal() {
  if(!categories.length) return notify('Categories are unavailable. Please try again after the site reconnects.');
  $('#pitchForm').reset(); $('#pitchForm').hidden=false; $('#formSuccess').hidden=true; openModal('writeModal');
}
async function submitPitch(e) {
  e.preventDefault();
  if(!configured) return notify('Supabase is not configured.');
  const fd=new FormData(e.currentTarget);
  const payload={name:String(fd.get('name')||'').trim(),email:String(fd.get('email')||'').trim(),title:String(fd.get('title')||'').trim(),category_id:fd.get('category_id'),pitch:String(fd.get('pitch')||'').trim()};
  if(payload.name.length<1 || payload.name.length>120) return notify('Name is required and must be no longer than 120 characters.');
  if(payload.title.length<1 || payload.title.length>180) return notify('Proposed title is required and must be no longer than 180 characters.');
  if(payload.pitch.length<1 || payload.pitch.length>5000) return notify('Pitch summary is required and must be no longer than 5000 characters.');
  if(!payload.category_id || !categories.some(c=>c.id===payload.category_id)) return notify('Choose a valid topic.');
  const button=e.currentTarget.querySelector('button[type="submit"]');
  try {
    button.disabled=true;
    const {error}=await supabase.from('article_pitches').insert(payload);
    if(error) throw error;
    e.currentTarget.hidden=true; $('#formSuccess').hidden=false;
  } catch(err) { notify(`Could not submit pitch: ${explainDbError(err)}`); }
  finally { button.disabled=false; }
}
// Sidebar: off-canvas drawer on mobile (<=850px), collapsible panel on desktop.
const mobileQuery=window.matchMedia('(max-width:850px)');
function syncSidebarState(){
  const sidebar=$('#sidebar'),toggle=$('#menuToggle');
  const visible=mobileQuery.matches?sidebar.classList.contains('open'):!document.body.classList.contains('sidebar-collapsed');
  toggle.setAttribute('aria-expanded',String(visible));
  toggle.setAttribute('aria-label',visible?'Close navigation':'Open navigation');
}
function openSidebar(){
  if(mobileQuery.matches){
    $('#sidebar').classList.add('open');$('#sidebarBackdrop').classList.add('open');
    document.body.classList.add('sidebar-locked');
  }else{
    document.body.classList.remove('sidebar-collapsed');localStorage.setItem('sidebarCollapsed','0');
  }
  syncSidebarState();
}
function closeSidebar(){
  if(mobileQuery.matches){
    $('#sidebar').classList.remove('open');$('#sidebarBackdrop').classList.remove('open');
    document.body.classList.remove('sidebar-locked');
  }else{
    document.body.classList.add('sidebar-collapsed');localStorage.setItem('sidebarCollapsed','1');
  }
  syncSidebarState();
}
function initSidebar(){
  const sidebar=$('#sidebar');
  if(localStorage.getItem('sidebarCollapsed')==='1')document.body.classList.add('sidebar-collapsed');
  $('#menuToggle').addEventListener('click',()=>{
    const visible=mobileQuery.matches?sidebar.classList.contains('open'):!document.body.classList.contains('sidebar-collapsed');
    visible?closeSidebar():openSidebar();
  });
  $('#sidebarClose').addEventListener('click',closeSidebar);
  $('#sidebarBackdrop').addEventListener('click',closeSidebar);
  // On mobile, tapping any link or action inside the drawer closes it.
  sidebar.addEventListener('click',e=>{if(mobileQuery.matches&&sidebar.classList.contains('open')&&e.target.closest('a, #sidebarWrite'))closeSidebar();});
  // Leaving mobile width with the drawer open: reset drawer state and unlock scroll.
  mobileQuery.addEventListener('change',()=>{sidebar.classList.remove('open');$('#sidebarBackdrop').classList.remove('open');document.body.classList.remove('sidebar-locked');syncSidebarState();});
  syncSidebarState();
}
function toggleTheme() {
  document.body.classList.toggle('dark');
  notify(document.body.classList.contains('dark')?'Dark appearance enabled':'Light appearance enabled');
}
const admin=initAdmin({
  configured, supabase, marked, DOMPurify,
  getSession:()=>session, getProfile:()=>profile, getCategories:()=>categories,
  isAuthReady:()=>authReady&&(loaded||loadFailed),
  reloadCategories:loadCategories, reloadPublic:loadPublicContent, reloadQuotes:loadQuotes,
  notify, showDecision, openModal, closeModal, explainDbError, slugify, go, showAuth, signOut, toggleTheme
});
async function init() {
  document.addEventListener('click',e=>{handleClick(e).catch(err=>notify(err.message));});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){$$('.modal-backdrop.open').forEach(m=>closeModal(m.id));if($('#sidebar').classList.contains('open'))closeSidebar();}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();($('#adminApp').hidden?$('#globalSearch'):$('#adminSearch')).focus();}
    if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-open]')){e.preventDefault();openArticle(e.target.dataset.open);}
  });
  $('#globalSearch').addEventListener('input',e=>{
    searchTerm=e.target.value.trim();
    if(currentPage!=='articles'){ if(searchTerm) go(`/articles?q=${encodeURIComponent(searchTerm)}`); return; }
    applyFeedState();
  });
  $('#sortSelect').addEventListener('change',e=>{sortBy=e.target.value;applyFeedState();});
  $('#writerSelect').addEventListener('change',e=>{writerFilter=e.target.value;applyFeedState();});
  window.addEventListener('popstate',()=>renderRoute());
  renderRoute();
  initSidebar();
  $('#adminPortalButton').addEventListener('click',e=>{e.preventDefault();e.stopPropagation();go('/admin');});
  $('#themeToggle').addEventListener('click',toggleTheme);
  $('#authForm').addEventListener('submit',authSubmit);
  $('#authSwitch').addEventListener('click',()=>{
    signupMode=!signupMode;$('#authHeading').innerHTML=signupMode?'Join the<br><em>Palace.</em>':'Welcome<br><em>back.</em>';
    $('#authIntro').textContent=signupMode?'Create an account to apply as a contributor and save your work.':'Sign in to continue.';
    $('#nameField').hidden=!signupMode;$('#authSubmit').textContent=signupMode?'Create account':'Sign in';$('#authSwitch').textContent=signupMode?'Already have an account? Sign in':'New here? Create an account';
  });
  $('#editorForm').addEventListener('submit',e=>{e.preventDefault();saveArticle(true);});
  $('#pitchForm').addEventListener('submit',submitPitch);
  $('#applicationForm').addEventListener('submit',submitContributorApplication);
  $('#decisionCancel').addEventListener('click',()=>{decisionActions=null;closeModal('decisionModal');});
  $('#decisionPrimary').addEventListener('click',()=>runDecision('primary').catch(err=>notify(err.message)));
  $('#decisionSecondary').addEventListener('click',()=>runDecision('secondary').catch(err=>notify(err.message)));
  $('#saveDraft').addEventListener('click',()=>saveArticle(false));
  if(!configured){notify('Supabase setup required — see SETUP.md');return;}
  try {
    await refreshSession();
    authReady=true;
    supabase.auth.onAuthStateChange((_event,newSession)=>{session=newSession;setTimeout(async()=>{try{await loadProfile(session?.user);updateAccountUI();if(currentPage==='admin')admin.render();}catch(e){notify(e.message);}},0);});
    await loadPublicContent();
    await loadQuotes();
  } catch(err){console.error(err);loadFailed=true;authReady=true;renderRoute();notify(err.message||'Could not connect to Supabase.');}
}
init();
