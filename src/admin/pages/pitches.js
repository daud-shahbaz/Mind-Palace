import { esc, relTime, fmtDate, pageHeader, tabs, pagination, emptyBox, pill, mountList } from '../ui.js';

const PAGE_SIZE = 10;

export async function pitchesPage(view, { api, alive, query }) {
  const sb = api.ctx.supabase;
  const [pending, accepted, rejected] = await Promise.all(['pending', 'accepted', 'rejected'].map(s => api.data.count('article_pitches', q => q.eq('status', s))));
  if (!alive()) return;
  const defaults = { status: 'pending' };
  const state = { ...defaults, ...query };
  view.innerHTML = `${pageHeader({ eyebrow: 'COMMUNITY', title: 'Article pitches', desc: 'Ideas sent in from the public form. Accept the ones you want developed.' })}
    ${tabs([{ key: 'pending', label: 'Pending', count: pending }, { key: 'accepted', label: 'Accepted', count: accepted }, { key: 'rejected', label: 'Rejected', count: rejected }, { key: 'all', label: 'All', count: pending + accepted + rejected }], state.status)}
    <div class="adm-results" data-adm-results></div>`;

  const card = p => `<article class="adm-card adm-pitch">
      <div class="adm-pitch-head"><div><h3>${esc(p.title)}</h3><small>${esc(p.name)} · <a class="inline-link" href="mailto:${esc(p.email)}?subject=${encodeURIComponent(`Re: your pitch “${p.title}”`)}">${esc(p.email)}</a> · ${esc(p.categories?.name || 'Uncategorised')} · ${relTime(p.created_at)}</small></div>${pill(p.status)}</div>
      <p class="adm-pitch-body">${esc(p.pitch)}</p>
      <div class="adm-row-actions">${p.status === 'pending'
        ? `<button class="primary-button adm-sm" data-adm-pitch="${p.id}" data-adm-to="accepted">Accept</button><button class="secondary-button adm-sm" data-adm-pitch="${p.id}" data-adm-to="rejected">Reject</button>`
        : `<small class="adm-muted">Decided ${fmtDate(p.reviewed_at)}</small><button class="secondary-button adm-sm" data-adm-pitch="${p.id}" data-adm-to="pending">Move back to pending</button>`}</div>
    </article>`;

  mountList(view, {
    path: location.pathname, defaults, initial: query, alive, markUrl: api.markUrl,
    fetchRows: async s => {
      let q = sb.from('article_pitches').select('id,name,email,title,pitch,status,created_at,reviewed_at,categories(name)', { count: 'exact' });
      if (s.status !== 'all') q = q.eq('status', s.status);
      q = q.order('created_at', { ascending: s.status === 'pending' }).range((s.page - 1) * PAGE_SIZE, s.page * PAGE_SIZE - 1);
      const { data, count, error } = await q;
      if (error && error.code === 'PGRST103') return { html: emptyBox('Nothing on this page') };
      if (error) throw error;
      return { html: data.length ? `<div class="adm-stack">${data.map(card).join('')}</div>${pagination({ page: s.page, pageSize: PAGE_SIZE, total: count })}` : emptyBox(s.status === 'pending' ? 'No pending pitches' : 'No pitches here') };
    }
  });

  view.addEventListener('click', async e => {
    const b = e.target.closest('[data-adm-pitch]'); if (!b) return;
    const to = b.dataset.admTo; b.disabled = true;
    const patch = to === 'pending' ? { status: 'pending', reviewed_at: null, reviewed_by: null } : { status: to, reviewed_at: new Date().toISOString(), reviewed_by: api.ctx.getSession().user.id };
    const { error } = await sb.from('article_pitches').update(patch).eq('id', b.dataset.admPitch);
    if (error) { b.disabled = false; return api.notify(`Could not update pitch: ${api.ctx.explainDbError(error)}`); }
    api.notify(to === 'pending' ? 'Pitch moved back to pending.' : `Pitch ${to}.`);
    api.rerender();
  });
}
