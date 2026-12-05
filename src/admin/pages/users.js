import { esc, fmtDate, pageHeader, tabs, pagination, emptyBox, rolePill, avatar, mountList, safeLike } from '../ui.js';

const PAGE_SIZE = 20;
const ROLE_FILTERS = { reader: ['reader'], contributor: ['contributor'], staff: ['editor', 'admin'] };

export async function usersPage(view, { api, alive, query }) {
  const { ctx } = api, sb = ctx.supabase, me = ctx.getSession().user.id;
  const count = (roles) => api.data.count('profiles', roles ? q => q.in('role', roles) : null);
  const [all, readers, contributors, staff] = await Promise.all([count(), count(ROLE_FILTERS.reader), count(ROLE_FILTERS.contributor), count(ROLE_FILTERS.staff)]);
  if (!alive()) return;
  const defaults = { role: 'all', q: '' };
  const state = { ...defaults, ...query };
  view.innerHTML = `${pageHeader({ eyebrow: 'COMMUNITY', title: 'Users', desc: 'Everyone with an account. Editors can grant or revoke contributor access; editor and admin roles are managed in the Supabase dashboard.' })}
    ${tabs([{ key: 'all', label: 'All', count: all }, { key: 'reader', label: 'Readers', count: readers }, { key: 'contributor', label: 'Contributors', count: contributors }, { key: 'staff', label: 'Editors & admins', count: staff }], state.role)}
    <div class="adm-filters"><input type="search" data-adm-filter="q" placeholder="Search by name or username…" value="${esc(state.q)}" aria-label="Search users"></div>
    <div class="adm-results" data-adm-results></div>`;

  mountList(view, {
    path: location.pathname, defaults, initial: query, alive, tabKey: 'role', markUrl: api.markUrl,
    fetchRows: async s => {
      let q = sb.from('profiles').select('id,full_name,username,avatar_url,role,contributor_status,created_at', { count: 'exact' });
      if (ROLE_FILTERS[s.role]) q = q.in('role', ROLE_FILTERS[s.role]);
      const term = safeLike(s.q);
      if (term) q = q.or(`full_name.ilike.%${term}%,username.ilike.%${term}%`);
      q = q.order('created_at', { ascending: false }).range((s.page - 1) * PAGE_SIZE, s.page * PAGE_SIZE - 1);
      const { data, count: total, error } = await q;
      if (error && error.code === 'PGRST103') return { html: emptyBox('Nothing on this page') };
      if (error) throw error;
      if (!data.length) return { html: emptyBox('No users match') };
      const ids = data.map(u => u.id);
      const posts = await sb.from('articles').select('author_id,status').in('author_id', ids);
      if (posts.error) throw posts.error;
      const tally = new Map();
      for (const p of posts.data || []) { const t = tally.get(p.author_id) || { total: 0, published: 0 }; t.total++; if (p.status === 'published') t.published++; tally.set(p.author_id, t); }
      const rows = data.map(u => {
        const t = tally.get(u.id) || { total: 0, published: 0 };
        const action = u.id === me ? '<span class="adm-muted">You</span>'
          : u.role === 'reader' ? `<button class="secondary-button adm-sm" data-adm-user="${u.id}" data-adm-to="contributor">Make contributor</button>`
          : u.role === 'contributor' ? `<button class="secondary-button adm-sm adm-danger" data-adm-user="${u.id}" data-adm-to="reader">Revoke access</button>`
          : '<span class="adm-muted">Managed in Supabase</span>';
        return `<tr><td><div class="adm-person">${avatar(u.full_name || '?', u.avatar_url)}<div><b>${esc(u.full_name || 'Unnamed')}</b><small>${u.username ? `@${esc(u.username)}` : 'no username'}</small></div></div></td><td>${rolePill(u.role)}</td><td>${t.published} published · ${t.total} total</td><td class="adm-nowrap">${fmtDate(u.created_at)}</td><td class="adm-actions-cell">${action}</td></tr>`;
      }).join('');
      return { html: `<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>User</th><th>Role</th><th>Articles</th><th>Joined</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>${pagination({ page: s.page, pageSize: PAGE_SIZE, total })}` };
    }
  });

  view.addEventListener('click', async e => {
    const b = e.target.closest('[data-adm-user]'); if (!b) return;
    const to = b.dataset.admTo;
    const grant = to === 'contributor';
    if (!await api.dialogs.confirm({ title: grant ? 'Make this user a contributor?' : 'Revoke contributor access?', message: grant ? 'They will be able to write and submit articles for review.' : 'They will no longer be able to submit articles. Existing articles are not deleted.', confirmLabel: grant ? 'Make contributor' : 'Revoke access' })) return;
    b.disabled = true;
    const { error } = await sb.from('profiles').update(grant ? { role: 'contributor', contributor_status: 'approved' } : { role: 'reader', contributor_status: 'none' }).eq('id', b.dataset.admUser);
    if (error) { b.disabled = false; return api.notify(`Could not change role: ${ctx.explainDbError(error)}`); }
    api.notify(grant ? 'User is now a contributor.' : 'Contributor access revoked.');
    api.rerender();
  });
}
