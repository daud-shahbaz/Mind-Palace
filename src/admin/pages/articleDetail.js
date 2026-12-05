import { esc, fmtDate, relTime, wordCount, readMins, pill, emptyBox, pageHeader } from '../ui.js';
import { toggleFeatured } from './featured.js';

export async function articleDetailPage(view, { api, alive, match }) {
  const id = decodeURIComponent(match[1]);
  const { ctx } = api, sb = ctx.supabase;
  const [art, hist] = await Promise.all([
    sb.from('articles').select('id,title,slug,excerpt,content,cover_image_url,status,is_featured,created_at,updated_at,published_at,category_id,categories(name),author:profiles!articles_author_id_fkey(full_name,username)').eq('id', id).maybeSingle(),
    sb.from('article_review_feedback').select('id,comments,created_at,reviewer:profiles!article_review_feedback_reviewer_id_fkey(full_name)').eq('article_id', id).order('created_at', { ascending: false })
  ]);
  if (art.error) throw art.error;
  if (hist.error) throw hist.error;
  if (!alive()) return;
  const a = art.data;
  if (!a) { view.innerHTML = `${pageHeader({ title: 'Article not found' })}${emptyBox('This article no longer exists', 'It may have been deleted.')}<a class="primary-button" href="/admin/articles">Back to all articles</a>`; return; }

  const cats = ctx.getCategories();
  const isPending = a.status === 'pending', isPublished = a.status === 'published';
  if (isPending) api.setNav('queue');

  /** Run a mutation, then sync the public site, badges and this page. */
  const run = async (fn, okMsg, { leaveTo } = {}) => {
    try {
      await fn();
      await ctx.reloadPublic();
      api.notify(okMsg);
      api.refreshBadges();
      leaveTo ? ctx.go(leaveTo) : api.rerender();
    } catch (err) { console.error(err); api.notify(`Could not complete that: ${ctx.explainDbError(err)}`); }
  };
  const setStatus = patch => async () => { const { error } = await sb.from('articles').update(patch).eq('id', id); if (error) throw error; };

  const feedbackHtml = (hist.data || []).length
    ? `<section class="adm-card"><div class="adm-card-head"><h2>Review history</h2></div>${hist.data.map(f => `<div class="revision-feedback"><strong>${fmtDate(f.created_at)} · ${esc(f.reviewer?.full_name || 'Editor')}</strong><p>${esc(f.comments)}</p></div>`).join('')}</section>` : '';

  const preview = () => `${a.cover_image_url ? `<img class="review-cover" src="${esc(a.cover_image_url)}" alt="">` : ''}
    <span class="reader-category">${esc((a.categories?.name || 'Uncategorised').toUpperCase())}</span>
    <h1 class="adm-article-title">${esc(a.title)}</h1><p class="reader-deck">${esc(a.excerpt || '')}</p>
    <div class="reader-content markdown-body">${ctx.DOMPurify.sanitize(ctx.marked.parse(a.content || '')) || '<p>No article body was provided.</p>'}</div>`;

  const editForm = () => `<form id="admEditForm" class="adm-edit-form">
      <label>Title<input name="title" required maxlength="180" value="${esc(a.title)}"></label>
      <label>Excerpt<textarea name="excerpt" rows="2" required maxlength="300">${esc(a.excerpt || '')}</textarea></label>
      <label>Category<select name="category_id">${cats.map(c => `<option value="${c.id}" ${c.id === a.category_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label>Body (Markdown)<textarea name="content" rows="22" required>${esc(a.content || '')}</textarea></label>
      <div class="adm-form-actions"><button type="button" class="secondary-button" id="admEditCancel">Cancel</button><button class="primary-button" type="submit">Save changes</button></div>
    </form>`;

  const actions = () => {
    const out = [];
    if (isPending) out.push(`<button class="primary-button" data-adm-act="publish">Publish article</button>`,
      `<label class="adm-feedback">Feedback for the writer<textarea id="admFeedback" rows="4" placeholder="What should the writer revise?"></textarea></label>`,
      `<button class="secondary-button" data-adm-act="changes">Request changes</button>`,
      `<button class="secondary-button adm-danger" data-adm-act="reject">Reject without feedback</button>`);
    else if (isPublished) out.push(`<a class="secondary-button" href="/article/${esc(a.slug)}" target="_blank" rel="noopener">View on site ↗</a>`,
      `<button class="secondary-button" data-adm-act="${a.is_featured ? 'unfeature' : 'feature'}">${a.is_featured ? '★ Remove from featured' : '☆ Feature on homepage'}</button>`,
      `<button class="secondary-button adm-danger" data-adm-act="unpublish">Unpublish</button>`);
    else out.push(`<p class="adm-muted">${a.status === 'rejected' ? 'Waiting for the writer to revise and resubmit.' : 'This draft hasn’t been submitted for review.'}</p>`,
      `<button class="secondary-button" data-adm-act="publish">Publish anyway</button>`);
    return out.join('');
  };

  const draw = editing => {
    view.innerHTML = `<a class="back-link" href="${isPending ? '/admin/queue' : '/admin/articles'}">← ${isPending ? 'Review queue' : 'All articles'}</a>
      <div class="adm-detail">
        <article class="adm-article">${editing ? editForm() : preview()}</article>
        <aside class="adm-side">
          <section class="adm-card"><div class="adm-card-head"><h2>Decision</h2>${pill(a.status)}</div>
            ${a.is_featured ? '<p class="adm-featured-note">★ Featured on the homepage</p>' : ''}
            <div class="adm-actions-stack">${actions()}</div></section>
          <section class="adm-card"><div class="adm-card-head"><h2>Details</h2></div>
            <dl class="adm-facts">
              <dt>Writer</dt><dd>${esc(a.author?.full_name || '—')}</dd>
              <dt>Category</dt><dd>${esc(a.categories?.name || '—')}</dd>
              <dt>Length</dt><dd>${wordCount(a.content).toLocaleString()} words · ${readMins(a.content)} min</dd>
              <dt>Created</dt><dd>${fmtDate(a.created_at)}</dd>
              <dt>Updated</dt><dd>${relTime(a.updated_at)}</dd>
              <dt>Published</dt><dd>${isPublished ? fmtDate(a.published_at) : '—'}</dd>
              <dt>Slug</dt><dd class="adm-mono">${esc(a.slug)}</dd>
            </dl>
            <div class="adm-actions-stack"><button class="secondary-button" data-adm-act="edit">Edit article</button><button class="secondary-button adm-danger" data-adm-act="delete">Delete article</button></div>
          </section>
          ${feedbackHtml}
        </aside>
      </div>`;
  };
  draw(false);

  view.addEventListener('click', async e => {
    if (e.target.closest('#admEditCancel')) return draw(false);
    const btn = e.target.closest('[data-adm-act]'); if (!btn) return;
    const act = btn.dataset.admAct, d = api.dialogs;
    if (act === 'edit') return draw(true);
    if (act === 'publish') {
      if (!await d.confirm({ title: 'Publish this article?', message: `“${a.title}” will go live on the public site immediately.`, confirmLabel: 'Publish' })) return;
      return run(setStatus({ status: 'published', published_at: new Date().toISOString() }), 'Article published.');
    }
    if (act === 'changes') {
      const comments = view.querySelector('#admFeedback')?.value.trim();
      if (!comments) return api.notify('Add feedback explaining what the writer should revise.');
      return run(async () => {
        const { error } = await sb.from('article_review_feedback').insert({ article_id: id, reviewer_id: ctx.getSession().user.id, comments });
        if (error) throw error;
        await setStatus({ status: 'rejected', published_at: null })();
      }, 'Revision request sent to the writer.', { leaveTo: '/admin/queue' });
    }
    if (act === 'reject') {
      if (!await d.confirm({ title: 'Reject this article?', message: 'It goes back to the writer as “changes requested” with no feedback attached.', confirmLabel: 'Reject' })) return;
      return run(setStatus({ status: 'rejected', published_at: null }), 'Article rejected.', { leaveTo: '/admin/queue' });
    }
    if (act === 'unpublish') {
      if (!await d.confirm({ title: 'Unpublish this article?', message: 'It is removed from the public site and returns to the writer as a draft. Featured status is cleared.', confirmLabel: 'Unpublish' })) return;
      return run(setStatus({ status: 'draft', published_at: null }), 'Article unpublished.');
    }
    if (act === 'feature' || act === 'unfeature') { if (await toggleFeatured(api, id, act === 'feature')) api.rerender(); return; }
    if (act === 'delete') {
      if (!await d.confirm({ title: 'Delete this article?', message: `“${a.title}” and its review history will be permanently deleted. This cannot be undone.`, confirmLabel: 'Delete permanently' })) return;
      return run(async () => { const { error } = await sb.from('articles').delete().eq('id', id); if (error) throw error; }, 'Article deleted.', { leaveTo: '/admin/articles' });
    }
  });

  view.addEventListener('submit', async e => {
    if (e.target.id !== 'admEditForm') return;
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    const patch = { title: v.title.trim(), excerpt: v.excerpt.trim(), category_id: v.category_id, content: v.content };
    if (!patch.title || !patch.excerpt || !patch.content.trim()) return api.notify('Title, excerpt and body are all required.');
    run(async () => { const { error } = await sb.from('articles').update(patch).eq('id', id); if (error) throw error; }, 'Changes saved.');
  });
}
