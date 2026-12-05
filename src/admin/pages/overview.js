import { esc, fmtDate, relTime, ageDays, plural, pageHeader, emptyBox } from '../ui.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function overviewPage(view, { api, alive }) {
  const sb = api.ctx.supabase;
  const since = new Date(); since.setDate(1); since.setHours(0, 0, 0, 0); since.setMonth(since.getMonth() - 5);
  const [counts, recent, pitches, apps, published, waiting] = await Promise.all([
    api.data.counts(),
    sb.from('articles').select('id,title,status,updated_at,author:profiles!articles_author_id_fkey(full_name)').order('updated_at', { ascending: false }).limit(6),
    sb.from('article_pitches').select('id,title,name,created_at').eq('status', 'pending').order('created_at', { ascending: false }).limit(4),
    sb.from('contributor_applications').select('id,created_at,user:profiles!contributor_applications_user_id_fkey(full_name)').eq('status', 'pending').order('created_at', { ascending: false }).limit(4),
    sb.from('articles').select('published_at').eq('status', 'published').gte('published_at', since.toISOString()),
    sb.from('articles').select('id,title,updated_at,author:profiles!articles_author_id_fkey(full_name)').eq('status', 'pending').order('updated_at', { ascending: true }).limit(5)
  ]);
  for (const r of [recent, pitches, apps, published, waiting]) if (r.error) throw r.error;
  if (!alive()) return;

  const first = (api.ctx.getProfile()?.full_name || '').split(/\s+/)[0] || 'there';
  const stats = [
    { label: 'Published', value: counts.published, href: '/admin/articles?status=published' },
    { label: 'In review', value: counts.pending, href: '/admin/queue', alert: counts.pending > 0 },
    { label: 'Pending pitches', value: counts.pitches, href: '/admin/pitches', alert: counts.pitches > 0 },
    { label: 'Applications', value: counts.applications, href: '/admin/applications', alert: counts.applications > 0 },
    { label: 'Contributors', value: counts.contributors, href: '/admin/users?role=contributor' },
    { label: 'Members', value: counts.members, href: '/admin/users' }
  ];

  // Publishing activity: last six calendar months.
  const buckets = [];
  for (let i = 5; i >= 0; i--) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); buckets.push({ y: d.getFullYear(), m: d.getMonth(), n: 0 }); }
  for (const row of published.data || []) {
    const d = new Date(row.published_at);
    const b = buckets.find(x => x.y === d.getFullYear() && x.m === d.getMonth());
    if (b) b.n++;
  }
  const peak = Math.max(1, ...buckets.map(b => b.n));

  const attention = [];
  for (const a of waiting.data || []) attention.push(`<a class="adm-attn-row" href="/admin/articles/${a.id}"><div><b>${esc(a.title)}</b><small>${esc(a.author?.full_name || 'Contributor')}</small></div><span class="adm-wait ${ageDays(a.updated_at) > 3 ? 'late' : ''}">Waiting ${relTime(a.updated_at).replace(' ago', '')}</span></a>`);
  if (counts.pitches) attention.push(`<a class="adm-attn-row" href="/admin/pitches"><div><b>${plural(counts.pitches, 'article pitch')}</b><small>Waiting for a decision</small></div><span class="adm-wait">Review →</span></a>`);
  if (counts.applications) attention.push(`<a class="adm-attn-row" href="/admin/applications"><div><b>${plural(counts.applications, 'contributor application')}</b><small>Waiting for a decision</small></div><span class="adm-wait">Review →</span></a>`);

  const label = { pending: 'submitted for review', published: 'is live', rejected: 'sent back for changes', draft: 'saved as a draft' };
  const feed = [
    ...(recent.data || []).map(a => ({ at: a.updated_at, href: `/admin/articles/${a.id}`, html: `<b>${esc(a.title)}</b> ${label[a.status] || a.status} <small>by ${esc(a.author?.full_name || 'Contributor')}</small>` })),
    ...(pitches.data || []).map(p => ({ at: p.created_at, href: '/admin/pitches', html: `New pitch <b>${esc(p.title)}</b> <small>from ${esc(p.name)}</small>` })),
    ...(apps.data || []).map(a => ({ at: a.created_at, href: '/admin/applications', html: `<b>${esc(a.user?.full_name || 'Someone')}</b> applied to contribute` }))
  ].sort((x, y) => new Date(y.at) - new Date(x.at)).slice(0, 8);

  view.innerHTML = `${pageHeader({ eyebrow: fmtDate(new Date()).toUpperCase(), title: `Welcome back, ${first}`, desc: 'Here’s what needs attention across the Palace.', actions: `<a class="secondary-button" href="/" target="_blank" rel="noopener">View site ↗</a>` })}
    <section class="adm-stats">${stats.map(s => `<a class="adm-stat ${s.alert ? 'alert' : ''}" href="${s.href}"><span>${esc(s.label)}</span><strong>${s.value}</strong></a>`).join('')}</section>
    <div class="adm-grid-2">
      <section class="adm-card"><div class="adm-card-head"><h2>Needs your attention</h2><a class="subtle-link" href="/admin/queue">Review queue ↗</a></div>${attention.length ? `<div class="adm-attn">${attention.join('')}</div>` : emptyBox('You’re all caught up', 'Nothing is waiting for review.')}</section>
      <section class="adm-card"><div class="adm-card-head"><h2>Published per month</h2><span class="adm-muted">Last 6 months</span></div>
        <div class="adm-chart" role="img" aria-label="Articles published per month">${buckets.map(b => `<div class="adm-bar"><span class="adm-bar-val">${b.n}</span><div class="adm-bar-fill" style="height:${Math.max(3, Math.round(b.n / peak * 100))}%"></div><span class="adm-bar-lbl">${MONTHS[b.m]}</span></div>`).join('')}</div></section>
    </div>
    <section class="adm-card"><div class="adm-card-head"><h2>Recent activity</h2></div>${feed.length ? `<ul class="adm-feed">${feed.map(f => `<li><a href="${f.href}"><span>${f.html}</span><time>${relTime(f.at)}</time></a></li>`).join('')}</ul>` : emptyBox('No activity yet')}</section>`;
}
