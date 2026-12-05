import { esc, plural, pageHeader, emptyBox } from '../ui.js';

export async function categoriesPage(view, { api, alive }) {
  const { ctx } = api, sb = ctx.supabase;
  const [cats, arts, pitches] = await Promise.all([
    sb.from('categories').select('id,name,slug,description,sort_order').order('sort_order').order('name'),
    sb.from('articles').select('category_id'),
    sb.from('article_pitches').select('category_id')
  ]);
  for (const r of [cats, arts, pitches]) if (r.error) throw r.error;
  if (!alive()) return;
  const rows = cats.data || [];
  const tally = (list) => { const m = new Map(); for (const r of list.data || []) m.set(r.category_id, (m.get(r.category_id) || 0) + 1); return m; };
  const articleCount = tally(arts), pitchCount = tally(pitches);

  const refresh = async msg => { await ctx.reloadCategories(); await ctx.reloadPublic(); if (msg) api.notify(msg); api.rerender(); };

  view.innerHTML = `${pageHeader({ eyebrow: 'SITE', title: 'Categories', desc: 'Topics shown across the public site. Renaming keeps the URL stable; categories in use can’t be deleted.', actions: '<button class="primary-button" id="admAddCategory">＋ New category</button>' })}
    ${rows.length ? `<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>Order</th><th>Category</th><th>Description</th><th>Usage</th><th></th></tr></thead><tbody>${rows.map((c, i) => {
      const a = articleCount.get(c.id) || 0, p = pitchCount.get(c.id) || 0, used = a + p > 0;
      return `<tr><td class="adm-nowrap"><button class="adm-icon-btn" data-adm-move="up" data-adm-cat="${c.id}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button class="adm-icon-btn" data-adm-move="down" data-adm-cat="${c.id}" ${i === rows.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button></td>
        <td class="adm-cell-main"><b>${esc(c.name)}</b><small class="adm-mono">/topics/${esc(c.slug)}</small></td><td>${esc(c.description || '—')}</td>
        <td class="adm-nowrap">${plural(a, 'article')}${p ? ` · ${plural(p, 'pitch')}` : ''}</td>
        <td class="adm-actions-cell"><button class="secondary-button adm-sm" data-adm-edit="${c.id}">Edit</button><button class="secondary-button adm-sm adm-danger" data-adm-delete="${c.id}" ${used ? `disabled title="In use by ${a + p} item(s)"` : ''}>Delete</button></td></tr>`;
    }).join('')}</tbody></table></div>` : emptyBox('No categories yet', 'Add the first one.')}`;

  const slugify = ctx.slugify;
  const fields = c => [
    { name: 'name', label: 'Name', required: true, maxlength: 60, value: c?.name || '', placeholder: 'e.g. Robotics' },
    { name: 'description', label: 'Description', type: 'textarea', rows: 3, maxlength: 180, value: c?.description || '', placeholder: 'What belongs in this category?' }
  ];

  view.querySelector('#admAddCategory').addEventListener('click', () => api.dialogs.form({
    title: 'New category', fields: fields(), submitLabel: 'Add category',
    onSubmit: async v => {
      const name = v.name.trim().replace(/\s+/g, ' '), slug = slugify(name);
      if (!slug) throw new Error('Use letters or numbers in the category name.');
      if (rows.some(c => c.name.toLowerCase() === name.toLowerCase() || c.slug === slug)) throw new Error('A category with this name already exists.');
      const next = rows.reduce((m, c) => Math.max(m, Number(c.sort_order) || 0), 0) + 1;
      const { error } = await sb.from('categories').insert({ name, slug, description: v.description.trim() || null, sort_order: next });
      if (error) throw error;
      await refresh(`Category “${name}” added.`);
    }
  }));

  view.addEventListener('click', async e => {
    const edit = e.target.closest('[data-adm-edit]'), del = e.target.closest('[data-adm-delete]'), mv = e.target.closest('[data-adm-move]');
    if (edit) {
      const c = rows.find(x => x.id === edit.dataset.admEdit);
      return api.dialogs.form({
        title: `Edit “${c.name}”`, fields: fields(c), submitLabel: 'Save changes',
        onSubmit: async v => {
          const name = v.name.trim().replace(/\s+/g, ' ');
          if (rows.some(x => x.id !== c.id && x.name.toLowerCase() === name.toLowerCase())) throw new Error('Another category already uses this name.');
          const { error } = await sb.from('categories').update({ name, description: v.description.trim() || null }).eq('id', c.id);
          if (error) throw error;
          await refresh('Category updated.');
        }
      });
    }
    if (del && !del.disabled) {
      const c = rows.find(x => x.id === del.dataset.admDelete);
      if (!await api.dialogs.confirm({ title: 'Delete category?', message: `Delete “${c.name}”? This cannot be undone.`, confirmLabel: 'Delete category' })) return;
      const { error } = await sb.from('categories').delete().eq('id', c.id);
      if (error) return api.notify(`Could not delete: ${ctx.explainDbError(error)}`);
      return refresh('Category deleted.');
    }
    if (mv && !mv.disabled) {
      const i = rows.findIndex(x => x.id === mv.dataset.admCat), j = mv.dataset.admMove === 'up' ? i - 1 : i + 1;
      const order = [...rows]; [order[i], order[j]] = [order[j], order[i]];
      mv.disabled = true;
      const results = await Promise.all(order.map((c, idx) => c.sort_order === idx + 1 ? null : sb.from('categories').update({ sort_order: idx + 1 }).eq('id', c.id)));
      const failed = results.find(r => r?.error);
      if (failed) return api.notify(`Could not reorder: ${ctx.explainDbError(failed.error)}`);
      return refresh();
    }
  });
}
