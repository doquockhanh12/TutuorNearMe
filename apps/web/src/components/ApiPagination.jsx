import { isApiMode } from '../api/mode.js';
import useDemoDomain from '../features/domain/DemoDomainContext.jsx';
import Button from './Button.jsx';

export default function ApiPagination({ resource, meta, onPageChange, label = 'Phân trang', disabled = false }) {
  const domain = useDemoDomain();
  if (!isApiMode()) return null;
  const page = meta || domain.listMeta?.[resource];
  if (!page) return null;
  const change = onPageChange || (value => domain.setListQuery(resource, { page: value }));
  return <nav aria-label={label} className="flow-toolbar">
    <Button variant="secondary" size="sm" disabled={disabled || domain.loading || page.page <= 1} onClick={() => change(page.page - 1)}>Trang trước</Button>
    <span>Trang {page.page}</span>
    <Button variant="secondary" size="sm" disabled={disabled || domain.loading || !page.hasMore} onClick={() => change(page.page + 1)}>Trang sau</Button>
  </nav>;
}
