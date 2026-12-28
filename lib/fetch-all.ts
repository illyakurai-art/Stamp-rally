const PAGE_SIZE = 1000;

/**
 * Supabase restituisce al massimo 1000 righe per richiesta, senza segnalarlo.
 * Legge tutte le pagine; la query deve avere un ordinamento univoco (es. per id).
 */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}
