import { esc, relTime, ageDays, pageHeader, tabs, pagination, emptyBox, pill, mountList, safeLike } from '../ui.js';

const PAGE_SIZE = 15;
const SORTS = { updated: ['updated_at', false], newest: ['created_at', false], oldest: ['created_at', true], title: ['title', true] };
const SORT_LABELS = { updated: 'Recently updated', newest: 'Newest first', oldest: 'Oldest first', title: 'Title A–Z' };

async function fetchArticles(sb, { status, category, q, sort, page }) {
  let query = sb.from('articles')
    .select('id,title,excerpt,status,is_featured,created_at,updated_at,published_at,category_id,categories(name),author:profiles!articles_author_id_fkey(full_name)', { count: 'exact' });
  if (status && status !== 'all') query = query.eq('status', status);
  if (category) query = query.eq('category_id', category);
  const s = safeLike(q);
  if (s) query = query.or(`title.ilike.%${s}%,excerpt.ilike.%${s}%`);
  const [col, asc] = SORTS[sort] || SORTS.updated;
  query = query.order(col, { ascending: asc }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  const { data, count, error } = await query;
  if (error && error.code === 'PGRST103') return { rows: [], total: 0 };
  if (error) throw error;
  return { rows: data || [], total: count || 0 };
}

function rowsHtml(rows, total, page, queue) {
  if (!rows.length) return queue
    ? emptyBox('The queue is empty', 'No articles are waiting for review.')
    : emptyBox('No articles match', 'Try a different search or filter.');
  const body = rows.map(a => {
    const late = queue && ageDays(a.updated_at) > 3;
    return `<tr>
      <td class="adm-cell-main"><a class="adm-row-title" href="/admin/articles/${a.id}">${esc(a.title)}</a>${a.is_featured ? ' <span class="adm-star" title="Featured on homepage">★</span>' : ''}<small>${esc(a.excerpt || '')}</small></td>
      <td>${esc(a.author?.full_name || '—')}</td>
      <td>${esc(a.categories?.name || '—')}</td>
      ${queue ? '' : `<td>${pill(a.status)}</td>`}
      <td class="adm-nowrap ${late ? 'adm-late' : ''}">${queue ? 'Submitted ' : ''}${relTime(queue ? a.updated_at : a.updated_at)}</td>
      <td class="adm-actions-cell"><a class="${queue ? 'primary-button' : 'secondary-button'} adm-sm" href="/admin/articles/${a.id}">${queue ? 'Review' : 'Open'} →</a></td>
    </tr>`;
  }).join('');
  return `<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>Article</th><th>Writer</th><th>Category</th>${queue ? '' : '<th>Status</th>'}<th>${queue ? 'Waiting' : 'Updated'}</th><th></th></tr></thead><tbody>${body}</tbody></table></div>${pagination({ page, pageSize: PAGE_SIZE, total })}`;
}

async function listPage(view, { api, alive, query }, queue) {
  const sb = api.ctx.supabase;
  const defaults = queue ? { status: 'pending', category: '', q: '', sort: 'oldest' } : { status: 'all', category: '', q: '', sort: 'updated' };
  const initial = { ...query };
  if (queue) initial.status = 'pending';
  const state = { ...defaults, ...initial };
  const counts = queue ? null : await api.data.counts();
  if (!alive()) return;
  const cats = api.ctx.getCategories();
  const tabItems = counts ? [
    { key: 'all', label: 'All', count: counts.articles },
    { key: 'published', label: 'Published', count: counts.published },
    { key: 'pending', label: 'In review', count: counts.pending },
    { key: 'draft', label: 'Drafts', count: counts.draft },
    { key: 'rejected', label: 'Changes requested', count: counts.rejected }
  ] : [];
  const sortKeys = queue ? ['oldest', 'newest'] : Object.keys(SORT_LABELS);

  view.innerHTML = `${pageHeader(queue
    ? { eyebrow: 'WORKFLOW', title: 'Review queue', desc: 'Articles submitted by writers, oldest first. Open one to read it in full and decide.' }
    : { eyebrow: 'WORKFLOW', title: 'All articles', desc: 'Every article on the platform, whatever its status.' })}
    ${queue ? '' : tabs(tabItems, state.status)}
    <div class="adm-filters">
      <input type="search" data-adm-filter="q" placeholder="Search title or excerpt…" value="${esc(state.q)}" aria-label="Search articles">
      <select data-adm-filter="category" aria-label="Category"><option value="">All categories</option>${cats.map(c => `<option value="${c.id}" ${state.category === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <select data-adm-filter="sort" aria-label="Sort">${sortKeys.map(k => `<option value="${k}" ${state.sort === k ? 'selected' : ''}>${SORT_LABELS[k]}</option>`).join('')}</select>
    </div>
    <div class="adm-results" data-adm-results></div>`;

  mountList(view, {
    path: location.pathname, defaults, initial, alive, markUrl: api.markUrl,
    fetchRows: async s => {
      const { rows, total } = await fetchArticles(sb, { ...s, status: queue ? 'pending' : s.status });
      return { html: rowsHtml(rows, total, s.page, queue) };
    }
  });
}

export const articlesPage = (view, ctx) => listPage(view, ctx, false);
export const queuePage = (view, ctx) => listPage(view, ctx, true);
