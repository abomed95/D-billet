import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { AlertTriangle, ChevronRight, CircleCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { API_BASE } from '../../lib/api';
import { apiError } from '../../lib/apiError';
import { formatNumber, formatPrice, plural } from '../../lib/format';

const REFRESH_MS = 30000;

const ALERTS = [
  ['payments_to_reconcile', '/admin/payments?status=to_reconcile', 'paiement à vérifier auprès de Waafi', 'paiements à vérifier auprès de Waafi'],
  ['pending_events', '/admin/events?status=pending', 'événement à valider', 'événements à valider'],
  ['pending_payouts', '/admin/payouts', 'reversement à traiter', 'reversements à traiter'],
  ['partner_requests', '/admin/partners', 'demande de partenariat à rappeler', 'demandes de partenariat à rappeler'],
  ['pending_refunds', '/admin/transactions', 'remboursement à traiter', 'remboursements à traiter'],
];
const SERVICES = [['event', 'Événements', 'bg-event'], ['train', 'Train', 'bg-train'], ['ferry', 'Ferry', 'bg-ferry']];

const Kpi = ({ label, value, detail, testId }) => (
  <div className="surface p-5" data-testid={testId}>
    <p className="text-sm font-semibold text-muted-foreground">{label}</p>
    <p className="amount mt-2 text-[1.75rem] font-extrabold leading-none">{value}</p>
    <p className="mt-2 text-sm text-muted-foreground">{detail}</p>
  </div>
);

const AdminDashboard = () => {
  const { getAuthHeaders } = useAuth();
  const [stats, setStats] = useState(null);
  const [alerts, setAlerts] = useState(null);
  const [failure, setFailure] = useState('');

  const load = useCallback(async () => {
    const headers = getAuthHeaders();
    try {
      const [statsResponse, alertsResponse] = await Promise.all([
        axios.get(`${API_BASE}/admin/stats`, { headers }),
        axios.get(`${API_BASE}/admin/alerts`, { headers }),
      ]);
      setStats(statsResponse.data);
      setAlerts(alertsResponse.data);
      setFailure('');
    } catch (error) {
      setFailure(apiError(error, 'Les indicateurs ne sont pas disponibles.'));
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  if (!stats) {
    return failure ? (
      <div className="surface p-8 text-center"><p className="font-semibold">{failure}</p><button type="button" onClick={load} className="btn btn-primary mt-5">Réessayer</button></div>
    ) : (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" role="status" aria-label="Chargement">{[0, 1, 2, 3].map((i) => <div key={i} className="h-32 animate-pulse rounded-2xl bg-secondary" />)}</div>
    );
  }

  const open = ALERTS.filter(([key]) => alerts?.[key] > 0);
  const top = Math.max(1, ...SERVICES.map(([key]) => stats.by_service[key].revenue));

  return (
    <div className="space-y-8">
      <h1 className="title-2">Vue d'ensemble</h1>
      {failure && <p className="notice notice-warning" role="alert">{failure} Les chiffres ci-dessous datent de la dernière actualisation.</p>}

      <section aria-labelledby="todo">
        <h2 id="todo" className="title-3 mb-3">À traiter</h2>
        {open.length ? (
          <ul className="surface divide-y divide-border overflow-hidden">
            {open.map(([key, to, one, many]) => (
              <li key={key}><Link to={to} className="flex min-h-[56px] items-center gap-3 px-5 py-3 font-semibold hover:bg-muted"><AlertTriangle size={19} aria-hidden="true" className="shrink-0 text-warning" /><span className="flex-1">{plural(alerts[key], one, many)}</span><ChevronRight size={18} aria-hidden="true" className="text-muted-foreground" /></Link></li>
            ))}
          </ul>
        ) : (
          <p className="surface flex items-center gap-3 p-5 font-semibold"><CircleCheck size={20} aria-hidden="true" className="text-success" /> Rien en attente.</p>
        )}
      </section>

      <section aria-label="Indicateurs" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi testId="admin-stat-0" label="Ventes confirmées" value={formatPrice(stats.total_revenue)} detail={`${plural(stats.total_tickets_sold, 'billet')}, avant réductions`} />
        <Kpi testId="admin-stat-1" label="Commission événements" value={formatPrice(stats.platform_revenue)} detail={`${stats.commission_rate} % des ventes d'événements`} />
        <Kpi testId="admin-stat-2" label="Clients avec compte" value={formatNumber(stats.total_customers)} detail={`${plural(stats.total_guests, 'achat sans compte', 'achats sans compte')}, ${plural(stats.total_organizers, 'organisateur')}`} />
        <Kpi testId="admin-stat-3" label="Événements à venir" value={formatNumber(stats.upcoming_events)} detail={`${plural(stats.total_events, 'événement')} au total`} />
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="surface p-5 sm:p-6" aria-labelledby="by-service">
          <h2 id="by-service" className="title-3">Ventes par service</h2>
          <ul className="mt-5 space-y-5">
            {SERVICES.map(([key, label, color]) => {
              const { tickets, revenue } = stats.by_service[key];
              return (
                <li key={key}>
                  <div className="flex items-baseline justify-between gap-3"><span className="font-semibold">{label} <span className="text-sm font-medium text-muted-foreground">{plural(tickets, 'billet')}</span></span><span className="amount">{formatPrice(revenue)}</span></div>
                  <div className="mt-2 h-2.5 rounded-full bg-secondary" aria-hidden="true"><div className={`h-full rounded-full ${color}`} style={{ width: `${(100 * revenue) / top}%` }} /></div>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="surface p-5 sm:p-6" aria-labelledby="gateway">
          <div className="flex items-center justify-between"><h2 id="gateway" className="title-3">Paiements en ligne</h2><Link to="/admin/payments" className="link inline-flex min-h-[44px] items-center text-sm">Voir le détail</Link></div>
          {stats.payment_success_rate === null && !stats.payments_pending && !stats.payments_to_reconcile ? (
            <p className="mt-3 text-muted-foreground">Aucun paiement Waafi enregistré pour le moment.</p>
          ) : (
            <dl className="mt-4 grid grid-cols-2 gap-5">
              {[['Taux de réussite', stats.payment_success_rate === null ? 'Pas encore' : `${stats.payment_success_rate} %`], ['Payés', formatNumber(stats.payments_paid)], ['Refusés ou annulés', formatNumber(stats.payments_failed)], ['En attente', formatNumber(stats.payments_pending)]].map(([label, value]) => (
                <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="amount text-xl font-extrabold">{value}</dd></div>
              ))}
            </dl>
          )}
        </section>
      </div>

      <section className="surface p-5 sm:p-6" aria-labelledby="top-events">
        <h2 id="top-events" className="title-3">Événements les plus vendus</h2>
        {stats.revenue_by_event.length ? (
          <ol className="mt-3 divide-y divide-border">
            {stats.revenue_by_event.map((item) => (
              <li key={item._id} className="flex items-center justify-between gap-4 py-3"><span className="min-w-0"><span className="block truncate font-semibold">{item._id}</span><span className="text-sm text-muted-foreground">{plural(item.count, 'billet vendu', 'billets vendus')}</span></span><span className="amount">{formatPrice(item.revenue)}</span></li>
            ))}
          </ol>
        ) : (
          <p className="mt-3 text-muted-foreground">Aucune vente d'événement pour le moment.</p>
        )}
      </section>
    </div>
  );
};

export default AdminDashboard;
