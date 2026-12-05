import { esc, relTime, fmtDate, pageHeader, tabs, pagination, emptyBox, pill, mountList, avatar } from '../ui.js';

const PAGE_SIZE = 10;

export async function applicationsPage(view, { api, alive, query }) {
  const { ctx } = api, sb = ctx.supabase;
  const [pending, approved, rejected] = await Promise.all(['pending', 'approved', 'rejected'].map(s => api.data.count('contributor_applications', q => q.eq('status', s))));
  if (!alive()) return;
  const defaults = { status: 'pending' };
  const state = { ...defaults, ...query };
  view.innerHTML = `${pageHeader({ eyebrow: 'COMMUNITY', title: 'Contributor applications', desc: 'Approving an application promotes the account to contributor so they can submit articles.' })}
    ${tabs([{ key: 'pending', label: 'Pending', count: pending }, { key: 'approved', label: 'Approved', count: approved }, { key: 'rejected', label: 'Rejected', count: rejected }, { key: 'all', label: 'All', count: pending + approved + rejected }], state.status)}
    <div class="adm-results" data-adm-results></div>`;

  const card = a => `<article class="adm-card adm-pitch">
      <div class="adm-pitch-head"><div class="adm-person">${avatar(a.user?.full_name || 'A', a.user?.avatar_url)}<div><h3>${esc(a.user?.full_name || 'Applicant')}</h3><small>${a.user?.username ? `@${esc(a.user.username)} · ` : ''}currently ${esc(a.user?.role || 'reader')} · applied ${relTime(a.created_at)}</small></div></div>${pill(a.status)}</div>
      <p class="adm-pitch-body">${esc(a.reason)}</p>
      <div class="adm-row-actions">${a.status === 'pending'
        ? `<button class="primary-button adm-sm" data-adm-app="${a.id}" data-adm-user="${a.user_id}" data-adm-to="approved">Approve contributor</button><button class="secondary-button adm-sm" data-adm-app="${a.id}" data-adm-user="${a.user_id}" data-adm-to="rejected">Reject</button>`
        : `<small class="adm-muted">Decided ${fmtDate(a.reviewed_at)}</small>`}</div>
    </article>`;

  mountList(view, {
    path: location.pathname, defaults, initial: query, alive, markUrl: api.markUrl,
    fetchRows: async s => {
      let q = sb.from('contributor_applications').select('id,user_id,reason,status,created_at,reviewed_at,user:profiles!contributor_applications_user_id_fkey(full_name,username,avatar_url,role)', { count: 'exact' });
      if (s.status !== 'all') q = q.eq('status', s.status);
      q = q.order('created_at', { ascending: s.status === 'pending' }).range((s.page - 1) * PAGE_SIZE, s.page * PAGE_SIZE - 1);
      const { data, count, error } = await q;
      if (error && error.code === 'PGRST103') return { html: emptyBox('Nothing on this page') };
      if (error) throw error;
      return { html: data.length ? `<div class="adm-stack">${data.map(card).join('')}</div>${pagination({ page: s.page, pageSize: PAGE_SIZE, total: count })}` : emptyBox(s.status === 'pending' ? 'No pending applications' : 'No applications here') };
    }
  });

  view.addEventListener('click', async e => {
    const b = e.target.closest('[data-adm-app]'); if (!b) return;
    const to = b.dataset.admTo, uid = b.dataset.admUser;
    if (to === 'approved' && !await api.dialogs.confirm({ title: 'Approve this contributor?', message: 'The account will be able to write and submit articles.', confirmLabel: 'Approve' })) return;
    b.disabled = true;
    try {
      if (to === 'approved') {
        const { error } = await sb.from('profiles').update({ role: 'contributor', contributor_status: 'approved' }).eq('id', uid);
        if (error) throw error;
      } else {
        const { error } = await sb.from('profiles').update({ contributor_status: 'rejected' }).eq('id', uid);
        if (error) throw error;
      }
      const { error } = await sb.from('contributor_applications').update({ status: to, reviewed_by: ctx.getSession().user.id, reviewed_at: new Date().toISOString() }).eq('id', b.dataset.admApp);
      if (error) throw error;
      api.notify(to === 'approved' ? 'Contributor approved.' : 'Application rejected.');
      api.rerender();
    } catch (err) { b.disabled = false; api.notify(`Could not update application: ${ctx.explainDbError(err)}`); }
  });
}
