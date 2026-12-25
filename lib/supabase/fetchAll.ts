// PostgREST returns at most 1,000 rows and says nothing when it cuts: a big
// archive quietly loses titles, a count quietly stops at 1000. Any read that
// grows with the archive goes through here.

const PAGE = 1000;

/**
 * Every row of a query, page after page. `page` must order by something unique
 * (add `.order('id')`), or rows can repeat or go missing between pages.
 *
 *   await fetchAll((from, to) => supabase.from('x').select('…').order('id').range(from, to))
 */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) {
      console.error('fetchAll:', error.message);
      return { data: rows, error };
    }
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE) return { data: rows, error: null };
  }
}
