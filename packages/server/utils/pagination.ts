/** Bound a requested page after filtering, including after the last row is deleted. */
export function pageWindow(total: number, page: unknown = 1, pageSize: unknown = undefined, defaultPageSize = 20) {
  const requestedSize = Number(pageSize), requestedPage = Number(page);
  const size = Number.isFinite(requestedSize) && requestedSize > 0 ? Math.max(1, Math.min(50, Math.floor(requestedSize))) : defaultPageSize;
  const last = Math.max(1, Math.ceil(total / size));
  const current = Math.min(last, Number.isFinite(requestedPage) && requestedPage > 0 ? Math.max(1, Math.floor(requestedPage)) : 1);
  return {total, page: current, pageSize: size, offset: (current - 1) * size};
}
