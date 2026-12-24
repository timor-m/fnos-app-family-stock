import type {PageResult} from '../types/api';

// Refresh the visible range for every screen size; loading the next page preserves earlier rows.
export async function readListPage<T, P extends PageResult<T>>(
  fetchPage: (page: number) => Promise<P>, page: number, previous: T[], key: (item: T) => string, append = false
): Promise<P> {
  const last = await fetchPage(page);
  const keepPrevious = append && last.page === page;
  const earlier = keepPrevious ? [] : await Promise.all(Array.from({length:last.page - 1}, (_, i) => fetchPage(i + 1)));
  const results = [...earlier, last];
  const items = [...(keepPrevious ? previous : []), ...results.flatMap(result => result.items)];
  return {...last, items: [...new Map(items.map(item => [key(item), item])).values()]};
}
