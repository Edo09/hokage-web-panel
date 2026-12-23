import { useSearchParams } from 'react-router-dom';
import { isLogFilter, LOG_FILTERS, type LogFilter } from '@/lib/payment-log';
import { FilterChips } from '@/components/ui/filter-chips';
import { PaymentLog, PremiumOffNote } from '@/components/shared/PaymentLog';

/** «Historial de pagos»: everything that happened around Premium, read-only. */
export default function Payments() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('filter');
  const filter: LogFilter = isLogFilter(raw) ? raw : 'all';
  const setFilter = (id: LogFilter) => setParams(id === 'all' ? {} : { filter: id }, { replace: true });

  return (
    <div className="flex animate-fade-up flex-col gap-4">
      <FilterChips aria-label="Filtrar el historial" options={LOG_FILTERS} value={filter} onChange={setFilter} />
      <PremiumOffNote />
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <PaymentLog key={filter} filter={filter} onShowAll={() => setFilter('all')} />
      </div>
    </div>
  );
}
