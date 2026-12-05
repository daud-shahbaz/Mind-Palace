import { esc, plural, pageHeader, emptyBox } from '../ui.js';

export async function quotesPage(view, { api, alive }) {
  const { ctx } = api, sb = ctx.supabase;
  const { data, error } = await sb.from('quotes').select('id,text,attribution,source,is_active,created_at').order('created_at', { ascending: false });
  if (error) throw error;
  if (!alive()) return;
  const rows = data || [], active = rows.filter(q => q.is_active).length;
  const refresh = async msg => { await ctx.reloadQuotes(); if (msg) api.notify(msg); api.rerender(); };

  view.innerHTML = `${pageHeader({ eyebrow: 'SITE', title: 'Quote library', desc: `${active} of ${plural(rows.length, 'quote')} active. Active quotes rotate on the public homepage.`, actions: '<button class="primary-button" id="admAddQuote">＋ New quote</button>' })}
    ${rows.length ? `<div class="adm-stack">${rows.map(q => `<article class="adm-card adm-quote ${q.is_active ? '' : 'inactive'}">
      <blockquote>“${esc(q.text)}”</blockquote><div class="adm-quote-foot"><span><b>${esc(q.attribution)}</b>${q.source ? ` · ${esc(q.source)}` : ''}</span>
      <div class="adm-row-actions"><button class="secondary-button adm-sm" data-adm-toggle="${q.id}">${q.is_active ? 'Hide' : 'Show'}</button><button class="secondary-button adm-sm" data-adm-edit="${q.id}">Edit</button><button class="secondary-button adm-sm adm-danger" data-adm-delete="${q.id}">Delete</button></div></div></article>`).join('')}</div>` : emptyBox('No quotes yet', 'Add one to start the homepage rotation.')}`;

  const fields = q => [
    { name: 'text', label: 'Quote', type: 'textarea', rows: 3, required: true, maxlength: 500, value: q?.text || '' },
    { name: 'attribution', label: 'Attribution', required: true, maxlength: 120, value: q?.attribution || '', placeholder: 'Author' },
    { name: 'source', label: 'Source (optional)', maxlength: 180, value: q?.source || '', placeholder: 'Book, essay or reference' }
  ];
  const clean = v => ({ text: v.text.trim(), attribution: v.attribution.trim(), source: v.source.trim() || null });

  view.querySelector('#admAddQuote').addEventListener('click', () => api.dialogs.form({
    title: 'New quote', fields: fields(), submitLabel: 'Add quote',
    onSubmit: async v => { const { error: e } = await sb.from('quotes').insert(clean(v)); if (e) throw e; await refresh('Quote added.'); }
  }));

  view.addEventListener('click', async e => {
    const t = e.target.closest('[data-adm-toggle]'), ed = e.target.closest('[data-adm-edit]'), del = e.target.closest('[data-adm-delete]');
    if (t) {
      const q = rows.find(x => x.id === t.dataset.admToggle);
      const { error: e2 } = await sb.from('quotes').update({ is_active: !q.is_active }).eq('id', q.id);
      if (e2) return api.notify(`Could not update quote: ${ctx.explainDbError(e2)}`);
      return refresh(q.is_active ? 'Quote hidden from the rotation.' : 'Quote is live again.');
    }
    if (ed) {
      const q = rows.find(x => x.id === ed.dataset.admEdit);
      return api.dialogs.form({ title: 'Edit quote', fields: fields(q), submitLabel: 'Save changes', onSubmit: async v => { const { error: e2 } = await sb.from('quotes').update(clean(v)).eq('id', q.id); if (e2) throw e2; await refresh('Quote updated.'); } });
    }
    if (del) {
      if (!await api.dialogs.confirm({ title: 'Delete this quote?', message: 'It is removed from the rotation permanently.', confirmLabel: 'Delete quote' })) return;
      const { error: e2 } = await sb.from('quotes').delete().eq('id', del.dataset.admDelete);
      if (e2) return api.notify(`Could not delete: ${ctx.explainDbError(e2)}`);
      return refresh('Quote deleted.');
    }
  });
}
