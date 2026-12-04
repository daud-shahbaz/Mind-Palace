import { createClient } from '@supabase/supabase-js';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { inject } from '@vercel/analytics';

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
let signupMode = false, quoteItems = [], quoteTimer = null, lastQuoteId = null, reviewingArticleId = null, decisionActions = null;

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
  const isAdmin=profile?.role==='admin';
  $('#dashboardEyebrow').textContent=isEditor?'ADMINISTRATION':'YOUR WORKSPACE';
  $('#dashboardTitle').innerHTML=isEditor?'Admin <em>portal.</em>':'Your <em>dashboard.</em>' ;
  const feedbackResult=posts.length?await supabase.from('article_review_feedback').select('id,article_id,comments,created_at,reviewer:profiles!article_review_feedback_reviewer_id_fkey(full_name)').in('article_id',posts.map(p=>p.id)).order('created_at',{ascending:false}):{data:[],error:null};
  if(feedbackResult.error) throw feedbackResult.error;
  const feedbackByArticle=new Map();
  for(const item of feedbackResult.data||[]) if(!feedbackByArticle.has(item.article_id)) feedbackByArticle.set(item.article_id,item);
  let html=`<p class="form-intro">Signed in as ${esc(session.user.email)} · ${esc(profile?.role||'reader')}</p>
    <div class="author-actions"><button class="primary-button" id="newArticleBtn">＋ New article</button><button class="secondary-button" id="signOutBtn">Sign out</button></div>
    <h3 style="font:700 14px Manrope;margin:22px 0 8px">Your articles</h3><div class="dashboard-list">${posts.length?posts.map(p=>{const fb=feedbackByArticle.get(p.id);const revisionRequested=p.status==='rejected'&&fb;return `<div class="dashboard-item"><div class="dashboard-item-main"><h4>${esc(p.title)}</h4><small>${esc(p.categories?.name||'Uncategorised')} · ${formatDate(p.created_at)}</small>${revisionRequested?`<div class="revision-feedback"><strong>EDITOR FEEDBACK · ${formatDate(fb.created_at)}</strong><p>${esc(fb.comments)}</p><small>By ${esc(fb.reviewer?.full_name||'Editorial team')}</small></div>`:''}</div><span class="status-pill ${revisionRequested?'status-revision':`status-${esc(p.status)}`} ">${revisionRequested?'Changes requested':esc(p.status)}</span><button data-edit="${p.id}">${revisionRequested?'Revise article':'Edit'}</button></div>`;}).join(''):'<div class="empty-state">You have not written anything yet.</div>'}</div>`;
  if(isEditor) {
    const {data:publishedForFeature,error:featureListError}=await supabase.from('articles').select('id,title,is_featured,featured_at,published_at,author:profiles!articles_author_id_fkey(full_name)').eq('status','published').order('featured_at',{ascending:false,nullsFirst:false}).order('published_at',{ascending:false});
    if(featureListError) throw featureListError;
    const featuredNow=(publishedForFeature||[]).filter(a=>a.is_featured);
    html+=`<section class="admin-section featured-admin"><h3 style="font:700 14px Manrope;margin:24px 0 8px">Homepage featured articles <span class="feature-count">${featuredNow.length}/3</span></h3><p class="form-intro">Choose up to three published articles for the homepage Featured Reading section. New selections appear first. Replacing an existing feature requires confirmation.</p><div class="dashboard-list">${(publishedForFeature||[]).map(a=>`<div class="dashboard-item"><div><h4>${esc(a.title)}</h4><small>By ${esc(a.author?.full_name||'Contributor')} · ${a.is_featured?'Featured':'Published'}</small></div><button data-feature-article="${a.id}" data-feature-next="${a.is_featured?'false':'true'}">${a.is_featured?'Unfeature':'Feature on homepage'}</button></div>`).join('')||'<div class="empty-state">Publish an article before featuring it.</div>'}</div></section>`;
    html+=`<section class="admin-section"><h3 style="font:700 14px Manrope;margin:24px 0 8px">Category management</h3><form id="categoryForm" class="category-admin-form"><label>Category name<input name="name" required minlength=2 maxlength=60 placeholder="e.g. Robotics"></label><label>Description<input name="description" maxlength=180 placeholder="What belongs in this category?"></label><button class="primary-button" type="submit">Add category</button></form><div class="dashboard-list">${categories.map(c=>`<div class="dashboard-item"><div><h4>${esc(c.name)}</h4><small>${esc(c.description||'No description')}</small></div><button data-delete-category="${c.id}">Delete</button></div>`).join('')||'<div class="empty-state">No categories have been created.</div>'}</div></section>`;
    const {data:quoteRows,error:quoteRowsError}=await supabase.from('quotes').select('id,text,attribution,source,is_active').order('created_at',{ascending:false});
    if(quoteRowsError) console.error('Could not load quote library:',quoteRowsError);
    html+=`<section class="admin-section"><h3 style="font:700 14px Manrope;margin:24px 0 8px">Quote library</h3><p class="form-intro">Quotes are stored in Supabase and rotate automatically on the public homepage. Add or remove entries here.</p><form id="quoteForm" class="quote-admin-form"><label>Quote<textarea name="text" rows="2" required minlength="10" maxlength="500" placeholder="Enter a quotation"></textarea></label><label>Attribution<input name="attribution" required minlength="1" maxlength="120" placeholder="Author"></label><label>Source (optional)<input name="source" maxlength="180" placeholder="Book, essay, or reference"></label><button class="primary-button" type="submit">Add quote</button></form><div class="dashboard-list">${(!quoteRowsError ? (quoteRows||[]) : []).map(q=>`<div class="dashboard-item quote-admin-item"><div><h4>${esc(q.text)}</h4><small>${esc(q.attribution)}${q.source?' · '+esc(q.source):''}</small></div><button data-delete-quote="${q.id}">Delete</button></div>`).join('')||`<div class="empty-state">${quoteRowsError?'Quote library unavailable: '+esc(quoteRowsError.message):'No quotes have been added.'}</div>`}</div></section>`;
    const {data:pending,error:pendingError}=await supabase.from('articles').select('id,title,status,author:profiles!articles_author_id_fkey(full_name)').eq('status','pending').order('created_at');
    if(pendingError) throw pendingError;
    html+=`<h3 style="font:700 14px Manrope;margin:24px 0 8px">Editorial queue</h3><div class="dashboard-list">${(pending||[]).map(p=>`<div class="dashboard-item"><div><h4>${esc(p.title)}</h4><small>By ${esc(p.author?.full_name||'Contributor')}</small></div><span class="status-pill status-pending">pending</span><button data-review="${p.id}">Review</button></div>`).join('')||'<div class="empty-state">No pending articles.</div>'}</div>`;
    const {data:pitches,error:pitchError}=await supabase.from('article_pitches').select('id,name,email,title,pitch,created_at,categories(name)').eq('status','pending').order('created_at');
    if(pitchError) throw pitchError;
    html+=`<h3 style="font:700 14px Manrope;margin:24px 0 8px">Article pitches</h3><div class="dashboard-list">${(pitches||[]).map(p=>`<div class="dashboard-item"><div><h4>${esc(p.title)}</h4><small>${esc(p.name)} · ${esc(p.email)} · ${esc(p.categories?.name||'Uncategorised')}</small><p>${esc(p.pitch)}</p></div><button data-pitch="${p.id}">Review</button></div>`).join('')||'<div class="empty-state">No pending pitches.</div>'}</div>`;
    const {data:apps,error:appsError}=await supabase.from('contributor_applications').select('id,reason,created_at,user:profiles!contributor_applications_user_id_fkey(full_name)').eq('status','pending').order('created_at');
    if(appsError) throw appsError;
    html+=`<h3 style="font:700 14px Manrope;margin:24px 0 8px">Contributor applications</h3><div class="dashboard-list">${(apps||[]).map(a=>`<div class="dashboard-item"><div><h4>${esc(a.user?.full_name||'Applicant')}</h4><small>${esc(a.reason)}</small></div><button data-application="${a.id}">Review</button></div>`).join('')||'<div class="empty-state">No pending applications.</div>'}</div>`;
  }
  $('#dashboardContent').innerHTML=html; openModal('dashboardModal');
}
async function reviewArticle(id) {
  if(!['editor','admin'].includes(profile?.role)) return notify('Only editors and admins can review articles.');
  const {data,error}=await supabase.from('articles').select('id,title,excerpt,content,cover_image_url,created_at,category_id,categories(name),author:profiles!articles_author_id_fkey(full_name)').eq('id',id).single();
  if(error) return notify(`Could not load article: ${error.message}`);
  reviewingArticleId=id;
  const rendered=DOMPurify.sanitize(marked.parse(data.content||''));
  const coverHtml=data.cover_image_url?`<img class="review-cover" src="${esc(data.cover_image_url)}" alt="Cover image">`:'';
  const {data:history,error:historyError}=await supabase.from('article_review_feedback').select('comments,created_at,reviewer:profiles!article_review_feedback_reviewer_id_fkey(full_name)').eq('article_id',id).order('created_at',{ascending:false});
  if(historyError) return notify(`Could not load review history: ${historyError.message}`);
  const historyHtml=(history||[]).length?`<section class="review-history"><h3>Previous editorial feedback</h3>${history.map(item=>`<div class="revision-feedback"><strong>${formatDate(item.created_at)} · ${esc(item.reviewer?.full_name||'Editor')}</strong><p>${esc(item.comments)}</p></div>`).join('')}</section>`:'';
  $('#reviewContent').innerHTML=`${coverHtml}<span class="reader-category">${esc((data.categories?.name||'Uncategorised').toUpperCase())}</span><h1>${esc(data.title)}</h1><p class="reader-deck">${esc(data.excerpt||'')}</p><div class="reader-meta">By <b>${esc(data.author?.full_name||'Contributor')}</b> · Submitted ${formatDate(data.created_at)} · ${readTime(data.content||'')}</div><div class="reader-content markdown-body">${rendered||'<p>No article body was provided.</p>'}</div>${historyHtml}`;
  $('#reviewComments').value='';
  openModal('reviewModal');
}
async function decideArticle(status) {
  if(!reviewingArticleId || !['published','rejected','revision_requested'].includes(status)) return;
  const button=$(`[data-review-action="${status}"]`); if(button) button.disabled=true;
  try {
    if(status==='revision_requested') {
      const comments=$('#reviewComments').value.trim();
      if(!comments) { if(button) button.disabled=false; return notify('Add feedback explaining what the writer should revise.'); }
      const {error:feedbackError}=await supabase.from('article_review_feedback').insert({article_id:reviewingArticleId,reviewer_id:session.user.id,comments});
      if(feedbackError) throw feedbackError;
    }
    const nextStatus=status==='revision_requested'?'rejected':status;
    const payload=nextStatus==='published'?{status:nextStatus,published_at:new Date().toISOString()}:{status:nextStatus,published_at:null};
    const {error}=await supabase.from('articles').update(payload).eq('id',reviewingArticleId);
    if(error) throw error;
    reviewingArticleId=null; closeModal('reviewModal');
    notify(status==='published'?'Article published.':status==='revision_requested'?'Revision request sent to the writer.':'Article rejected.');
    await loadPublicContent(); await openDashboard();
  } catch(err) { notify(`Could not complete editorial decision: ${explainDbError(err)}`); }
  finally { if(button) button.disabled=false; }
}
async function toggleFeaturedArticle(articleId, shouldFeature, confirmedReplacement=false) {
  if(!['editor','admin'].includes(profile?.role)) return notify('Only editors and admins can manage featured articles.');
  try {
    if(shouldFeature && !confirmedReplacement) {
      const {data:current,error:countError}=await supabase.from('articles').select('id,title').eq('status','published').eq('is_featured',true).neq('id',articleId).order('featured_at',{ascending:true,nullsFirst:true});
      if(countError) throw countError;
      if((current||[]).length>=3) {
        const oldest=current[0];
        return showDecision({title:'Replace a featured article?',message:`The homepage already has three featured articles. Featuring this article will remove “${oldest.title}” from the selection. Continue?`,primaryLabel:'Replace oldest feature',secondaryLabel:'Keep current selection',onPrimary:()=>toggleFeaturedArticle(articleId,true,true)});
      }
    }
    const {data,error}=await supabase.rpc('set_article_featured',{p_article_id:articleId,p_featured:shouldFeature,p_replace_oldest:confirmedReplacement});
    if(error) throw error;
    await loadPublicContent();
    await openDashboard();
    const replaced=data?.replaced_title;
    notify(shouldFeature?(replaced?`Article featured. “${replaced}” was removed from the homepage.`:'Article featured on the homepage.'):'Article removed from featured reading.');
  } catch(err) {
    console.error('Featured article update failed:',err);
    notify(`Could not update featured status: ${explainDbError(err)}`);
  }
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
    if(u.origin===location.origin&&!/\.[a-z0-9]+$/i.test(u.pathname)){ e.preventDefault(); return go(u.pathname+u.search); }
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
  const review=e.target.closest('[data-review]');if(review)return reviewArticle(review.dataset.review);
  const featureButton=e.target.closest('[data-feature-article]');if(featureButton)return toggleFeaturedArticle(featureButton.dataset.featureArticle,featureButton.dataset.featureNext==='true');
  const reviewAction=e.target.closest('[data-review-action]');if(reviewAction)return decideArticle(reviewAction.dataset.reviewAction);
  const deleteQuoteButton=e.target.closest('[data-delete-quote]');if(deleteQuoteButton)return deleteQuote(deleteQuoteButton.dataset.deleteQuote);
  const pitch=e.target.closest('[data-pitch]');if(pitch)return reviewPitch(pitch.dataset.pitch);
  const app=e.target.closest('[data-application]');if(app)return reviewApplication(app.dataset.application);
  const deleteCategory=e.target.closest('[data-delete-category]');
  if(deleteCategory) return deleteCategoryById(deleteCategory.dataset.deleteCategory);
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
async function reviewPitch(id) {
  showDecision({title:'Review article pitch',message:'Accept this pitch for development, or reject it. The submitter’s pitch status will be updated.',primaryLabel:'Accept pitch',secondaryLabel:'Reject pitch',onPrimary:()=>updatePitchStatus(id,'accepted'),onSecondary:()=>updatePitchStatus(id,'rejected')});
}

async function updatePitchStatus(id,status) {
  const {error}=await supabase.from('article_pitches').update({status,reviewed_at:new Date().toISOString(),reviewed_by:session.user.id}).eq('id',id);
  if(error) return notify(`Could not review pitch: ${error.message}`);
  notify(`Pitch ${status}.`); await openDashboard();
}
async function createQuote(e) {
  e.preventDefault();
  const form=e.target;
  if(!(form instanceof HTMLFormElement) || form.id!=='quoteForm') return;
  if(!['editor','admin'].includes(profile?.role)) return notify('Only editors and admins can manage quotes.');
  const fd=new FormData(form);
  const payload={text:String(fd.get('text')||'').trim(),attribution:String(fd.get('attribution')||'').trim(),source:String(fd.get('source')||'').trim()||null};
  if(payload.text.length<1 || payload.text.length>500) return notify('Quote is required and must be no longer than 500 characters.');
  if(payload.attribution.length<1 || payload.attribution.length>120) return notify('Attribution is required and must be no longer than 120 characters.');
  const {error}=await supabase.from('quotes').insert(payload);
  if(error) return notify(`Could not add quote: ${explainDbError(error)}`);
  await loadQuotes(); await openDashboard(); notify('Quote added to the library.');
}
async function deleteQuote(id) {
  if(!['editor','admin'].includes(profile?.role)) return notify('Only editors and admins can manage quotes.');
  showDecision({title:'Remove this quote?',message:'This removes the quote from the public rotation. This action cannot be undone.',primaryLabel:'Remove quote',onPrimary:async()=>{const {error}=await supabase.from('quotes').delete().eq('id',id);if(error)return notify(`Could not delete quote: ${error.message}`);await loadQuotes();await openDashboard();notify('Quote removed.');}});
}

async function createCategory(e) {
  e.preventDefault();
  if(!configured) return notify('Supabase is not configured. Check the .env file.');
  if(!session || !['editor','admin'].includes(profile?.role)) return notify('Only signed-in editors and admins can manage categories.');
  const form=e.target;
  if(!(form instanceof HTMLFormElement) || form.id!=='categoryForm') return;
  const button=form.querySelector('button[type="submit"]');
  const fd=new FormData(form);
  const name=String(fd.get('name')||'').trim().replace(/\s+/g,' ');
  const description=String(fd.get('description')||'').trim();
  const slug=slugify(name);
  if(name.length<1 || name.length>60) return notify('Category name is required and must be no longer than 60 characters.');
  if(!slug) return notify('Use letters or numbers in the category name.');
  if(categories.some(c=>c.name.toLocaleLowerCase()===name.toLocaleLowerCase())) return notify('A category with this name already exists.');
  if(button) { button.disabled=true; button.textContent='Adding…'; }
  try {
    const {data:existing,error:lookupError}=await supabase.from('categories').select('id').eq('slug',slug).maybeSingle();
    if(lookupError) throw lookupError;
    if(existing) throw new Error('A category with a similar name already exists.');
    const nextOrder=categories.reduce((max,c)=>Math.max(max,Number(c.sort_order)||0),0)+1;
    const {error}=await supabase.from('categories').insert({name,slug,description:description||null,sort_order:nextOrder});
    if(error) throw error;
    await loadCategories();
    await openDashboard();
    notify(`Category “${name}” added.`);
  } catch(err) {
    console.error('Category creation failed:',err);
    notify(`Could not add category: ${explainDbError(err)}`);
  } finally {
    if(button) { button.disabled=false; button.textContent='Add category'; }
  }
}
async function deleteCategoryById(id) {
  if(!['editor','admin'].includes(profile?.role)) return notify('Only editors and admins can manage categories.');
  const category=categories.find(c=>c.id===id); if(!category) return;
  showDecision({title:'Delete category?',message:`Delete “${category.name}”? Categories used by articles or pitches cannot be deleted.`,primaryLabel:'Delete category',onPrimary:async()=>{const {error}=await supabase.from('categories').delete().eq('id',id);if(error)return notify(error.message);if(filter===category.name)filter='All';await loadPublicContent();await openDashboard();notify('Category deleted.');}});
}

async function reviewApplication(id) {
  const {data:app,error}=await supabase.from('contributor_applications').select('user_id').eq('id',id).single();
  if(error)return notify(error.message);
  showDecision({title:'Review contributor application',message:'Approve this account as a contributor, or reject the application.',primaryLabel:'Approve contributor',secondaryLabel:'Reject application',onPrimary:async()=>{const {error:e}=await supabase.from('profiles').update({role:'contributor',contributor_status:'approved'}).eq('id',app.user_id);if(e)return notify(e.message);const {error:ae}=await supabase.from('contributor_applications').update({status:'approved',reviewed_by:session.user.id,reviewed_at:new Date().toISOString()}).eq('id',id);if(ae)return notify(ae.message);notify('Contributor approved.');await openDashboard();},onSecondary:async()=>{const {error:e}=await supabase.from('contributor_applications').update({status:'rejected',reviewed_by:session.user.id,reviewed_at:new Date().toISOString()}).eq('id',id);if(e)return notify(e.message);notify('Application rejected.');await openDashboard();}});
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
async function init() {
  document.addEventListener('click',e=>{handleClick(e).catch(err=>notify(err.message));});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){$$('.modal-backdrop.open').forEach(m=>closeModal(m.id));if($('#sidebar').classList.contains('open'))closeSidebar();}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();$('#globalSearch').focus();}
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
  $('#adminPortalButton').addEventListener('click',async e=>{e.preventDefault();e.stopPropagation();try{await openDashboard();}catch(err){console.error(err);notify(`Could not open admin dashboard: ${err.message}`);}});
  $('#themeToggle').addEventListener('click',()=>{document.body.classList.toggle('dark');notify(document.body.classList.contains('dark')?'Dark appearance enabled':'Light appearance enabled');});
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
  document.addEventListener('submit',e=>{
    if(e.target instanceof HTMLFormElement && e.target.id==='categoryForm') createCategory(e).catch(err=>notify(`Could not add category: ${explainDbError(err)}`));
    if(e.target instanceof HTMLFormElement && e.target.id==='quoteForm') createQuote(e).catch(err=>notify(`Could not add quote: ${explainDbError(err)}`));
  });
  $('#saveDraft').addEventListener('click',()=>saveArticle(false));
  if(!configured){notify('Supabase setup required — see SETUP.md');return;}
  try {
    await refreshSession();
    supabase.auth.onAuthStateChange((_event,newSession)=>{session=newSession;setTimeout(async()=>{try{await loadProfile(session?.user);updateAccountUI();}catch(e){notify(e.message);}},0);});
    await loadPublicContent();
    await loadQuotes();
  } catch(err){console.error(err);loadFailed=true;render();notify(err.message||'Could not connect to Supabase.');}
}
init();