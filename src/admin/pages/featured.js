import { esc, relTime, pageHeader, emptyBox, debounce } from '../ui.js';

/** Feature / unfeature an article through the existing set_article_featured RPC. */
export async function toggleFeatured(api, id, shouldFeature, confirmed = false) {
  const sb = api.ctx.supabase;
  try {
    if (shouldFeature && !confirmed) {
      const { data: current, error } = await sb.from('articles').select('id,title').eq('status', 'published').eq('is_featured', true).neq('id', id).order('featured_at', { ascending: true, nullsFirst: true });
      if (error) throw error;
      if ((current || []).length >= 3) {
        const ok = await api.dialogs.confirm({ title: 'Replace a featured article?', message: `The homepage already has three featured articles. Featuring this one removes “${current[0].title}” from the selection. Continue?`, confirmLabel: 'Replace oldest' });
        if (!ok) return false;
        confirmed = true;
      }
    }
    const { data, error } = await sb.rpc('set_article_featured', { p_article_id: id, p_featured: shouldFeature, p_replace_oldest: confirmed });
    if (error) throw error;
    await api.ctx.reloadPublic();
    api.notify(shouldFeature ? (data?.replaced_title ? `Featured. “${data.replaced_title}” was removed from the homepage.` : 'Article featured on the homepage.') : 'Removed from featured reading.');
    return true;
  } catch (err) {
    console.error(err);
    api.notify(`Could not update featured status: ${api.ctx.explainDbError(err)}`);
    return false;
  }
}

export async function featuredPage(view, { api, alive }) {
  const { data, error } = await api.ctx.supabase.from('articles')
    .select('id,title,is_featured,featured_at,published_at,categories(name),author:profiles!articles_author_id_fkey(full_name)')
    .eq('status', 'published').order('featured_at', { ascending: false, nullsFirst: false }).order('published_at', { ascending: false }).limit(300);
  if (error) throw error;
  if (!alive()) return;
  const all = data || [], featured = all.filter(a => a.is_featured).slice(0, 3);
  const slots = [0, 1, 2].map(i => {
    const a = featured[i];
    return a
      ? `<div class="adm-slot filled"><span class="adm-slot-n">${i + 1}</span><div><b>${esc(a.title)}</b><small>${esc(a.author?.full_name || 'Contributor')} · featured ${relTime(a.featured_at)}</small></div><button class="secondary-button adm-sm" data-adm-unfeature="${a.id}">Remove</button></div>`
      : `<div class="adm-slot"><span class="adm-slot-n">${i + 1}</span><div><b>Empty slot</b><small>Feature a published article below.</small></div></div>`;
  }).join('');

  view.innerHTML = `${pageHeader({ eyebrow: 'WORKFLOW', title: 'Featured reading', desc: 'Up to three published articles appear in the homepage Featured section, newest selection first.' })}
    <section class="adm-slots">${slots}</section>
    <div class="adm-card-head"><h2>Published articles</h2></div>
    <div class="adm-filters"><input type="search" id="admFeatSearch" placeholder="Filter published articles…" aria-label="Filter published articles"></div>
    <div class="adm-list" id="admFeatList"></div>`;

  const list = view.querySelector('#admFeatList');
  const draw = term => {
    const t = term.toLowerCase();
    const rows = all.filter(a => !t || a.title.toLowerCase().includes(t) || (a.author?.full_name || '').toLowerCase().includes(t));
    list.innerHTML = rows.length ? rows.map(a => `<div class="adm-list-row"><div><a class="adm-row-title" href="/admin/articles/${a.id}">${esc(a.title)}</a><small>${esc(a.author?.full_name || 'Contributor')} · ${esc(a.categories?.name || 'Uncategorised')}</small></div>${a.is_featured ? `<span class="adm-pill ok">Featured</span><button class="secondary-button adm-sm" data-adm-unfeature="${a.id}">Remove</button>` : `<button class="primary-button adm-sm" data-adm-feature="${a.id}">Feature</button>`}</div>`).join('') : emptyBox('No matches');
  };
  draw('');
  view.querySelector('#admFeatSearch').addEventListener('input', debounce(e => draw(e.target.value.trim()), 200));
  view.addEventListener('click', async e => {
    const f = e.target.closest('[data-adm-feature]'), u = e.target.closest('[data-adm-unfeature]');
    if (!f && !u) return;
    if (await toggleFeatured(api, (f || u).dataset.admFeature || (f || u).dataset.admUnfeature, !!f)) api.rerender();
  });
}
