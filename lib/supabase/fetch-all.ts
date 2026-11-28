/**
 * PostgREST answers HTTP 200 but caps every request at the project's max-rows
 * setting (`db-max-rows`, 1000 on this project), so an unpaged select silently
 * drops every row past the cap — the teacher dashboard and statistics pages
 * were reading 1000 of 1086 conversations without any error. This helper
 * pages a query forward until a page comes back short.
 *
 * Two requirements on `build`:
 *   - every page needs a fresh query chain: postgrest-js builders are
 *     single-use and `range()` mutates the URL of the builder it is called on,
 *   - and a stable ORDER BY on a unique column (e.g. `.order("id")`), so page
 *     windows cannot overlap or skip rows.
 */
export type FetchPage<T> = {
  data: T[] | null;
  error: { message: string } | null;
  /**
   * Exact row count, present only when the request asked for it
   * (`select(..., { count: "exact" })`). PostgREST returns it in the
   * `content-range` header.
   */
  count?: number | null;
};

/**
 * Reads a page and returns its rows.
 *
 * The first page is asked for with an exact count; the remaining pages are
 * then known up front and fetched **in parallel**. Every page is a separate
 * HTTP round trip, and a round trip to Supabase costs a few hundred
 * milliseconds, so paging sequentially was the single largest cost of a page
 * render: a table with 1600 rows cost four sequential round trips, and now
 * costs two (the first page, then the other three at once).
 *
 * When the count is not available the pages are walked sequentially, exactly
 * as before.
 */
export async function fetchAll<T>(
  // The raw postgrest-js builder is deliberately typed as an unshaped
  // thenable: with an untyped supabase client its embed rows are `any[]`
  // arrays, so forcing the caller to cast and then casting once here keeps
  // the call sites clean.
  build: (range: { from: number; to: number }) => PromiseLike<unknown>,
  pageSize = 500
): Promise<T[]> {
  const first = (await build({ from: 0, to: pageSize - 1 })) as FetchPage<T>;
  if (first.error) throw new Error(`fetchAll: ${first.error.message}`);

  const rows: T[] = [...(first.data ?? [])];
  const total = typeof first.count === "number" ? first.count : null;

  // No count: fall back to the sequential walk, exactly as before.
  if (total === null) {
    if (rows.length < pageSize) return rows;
    let from = pageSize;
    while (true) {
      const result = (await build({ from, to: from + pageSize - 1 })) as FetchPage<T>;
      if (result.error) throw new Error(`fetchAll: ${result.error.message}`);
      const page = result.data ?? [];
      rows.push(...page);
      if (page.length < pageSize) break;
      from += pageSize;
    }
    return rows;
  }

  if (total <= rows.length) return rows;

  const pageCount = Math.ceil(total / pageSize);
  const rest = await Promise.all(
    Array.from({ length: pageCount - 1 }, (_, i) => {
      const from = (i + 1) * pageSize;
      return build({ from, to: from + pageSize - 1 });
    })
  );
  for (const page of rest) {
    const result = page as FetchPage<T>;
    if (result.error) throw new Error(`fetchAll: ${result.error.message}`);
    rows.push(...(result.data ?? []));
  }

  // The count is the contract: if the rows do not add up, the server capped
  // the page somewhere and the result would silently be short.
  if (rows.length < total) {
    throw new Error(`fetchAll: expected ${total} rows, received ${rows.length}`);
  }
  return rows;
}

/**
 * Max ids per `in()` filter. PostgREST puts the whole filter in the request
 * URL, so an id list that is large enough gets rejected by the gateway before
 * the query runs: 1086 conversation UUIDs (~40 KB) came back as
 * `400 Bad Request`.
 *
 * 200 UUIDs is ~7.4 KB, which keeps the whole request line inside the 8 KB
 * budget the gateway accepts, and still cuts a thousand conversations from
 * eleven requests down to six.
 */
export const ID_CHUNK_SIZE = 200;

export function chunkIds<T>(ids: readonly T[], size = ID_CHUNK_SIZE): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < ids.length; i += size) chunks.push(ids.slice(i, i + size));
  return chunks;
}

/**
 * `fetchAll` for a query filtered by an arbitrary number of ids: one paged
 * request per id chunk, all chunks in flight together. Use this whenever the
 * id list comes from another query and can reach the thousands — both the
 * filter (URL length) and the row window (max-rows) have to stay small.
 */
export async function fetchAllInChunks<T>(
  ids: readonly string[],
  build: (chunk: string[], range: { from: number; to: number }) => PromiseLike<unknown>,
  pageSize = 500
): Promise<T[]> {
  const pages = await Promise.all(
    chunkIds(ids).map((chunk) => fetchAll<T>((range) => build(chunk, range), pageSize))
  );
  return pages.flat();
}
