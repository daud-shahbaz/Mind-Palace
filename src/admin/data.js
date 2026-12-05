// Shared aggregate queries. RLS gives editors/admins read access to every row,
// so exact head-counts are cheap and need no extra tables or RPCs.
export function createData(sb) {
  const count = async (table, apply) => {
    let q = sb.from(table).select('id', { count: 'exact', head: true });
    if (apply) q = apply(q);
    const { count: c, error } = await q;
    if (error) throw error;
    return c || 0;
  };
  return {
    count,
    async counts() {
      const [published, pending, draft, rejected, pitches, applications, contributors, members] = await Promise.all([
        count('articles', q => q.eq('status', 'published')),
        count('articles', q => q.eq('status', 'pending')),
        count('articles', q => q.eq('status', 'draft')),
        count('articles', q => q.eq('status', 'rejected')),
        count('article_pitches', q => q.eq('status', 'pending')),
        count('contributor_applications', q => q.eq('status', 'pending')),
        count('profiles', q => q.eq('role', 'contributor')),
        count('profiles')
      ]);
      return { published, pending, draft, rejected, pitches, applications, contributors, members, articles: published + pending + draft + rejected };
    },
    async badges() {
      const [queue, pitches, applications] = await Promise.all([
        count('articles', q => q.eq('status', 'pending')),
        count('article_pitches', q => q.eq('status', 'pending')),
        count('contributor_applications', q => q.eq('status', 'pending'))
      ]);
      return { queue, pitches, applications };
    }
  };
}
