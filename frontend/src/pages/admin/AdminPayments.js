import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../../context/AuthContext';
import { API_BASE } from '../../lib/api';
import { apiError } from '../../lib/apiError';
import { formatDateTime, formatPrice } from '../../lib/format';

const STATUS = {
  to_reconcile: ['À vérifier', 'badge-warning'],
  pending: ['En attente', 'badge-warning'],
  paid: ['Payé', 'badge-success'],
  cancelled: ['Annulé', 'badge-neutral'],
  failed: ['Refusé', 'badge-danger'],
};
const SOURCES = { event: 'Événement', train: 'Train', ferry: 'Ferry' };

const AdminPayments = () => {
  const { getAuthHeaders } = useAuth();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || '';
  const [payments, setPayments] = useState(null);
  const [failure, setFailure] = useState('');

  const load = useCallback(async () => {
    setPayments(null);
    setFailure('');
    try {
      const { data } = await axios.get(`${API_BASE}/admin/payments${status ? `?status=${status}` : ''}`, { headers: getAuthHeaders() });
      setPayments(data);
    } catch (error) {
      setPayments([]);
      setFailure(apiError(error, 'Les paiements ne sont pas disponibles.'));
    }
  }, [status, getAuthHeaders]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="title-2">Paiements Waafi</h1>
        <p className="mt-1 max-w-2xl leading-7 text-muted-foreground">« À vérifier » : Waafi n'a pas répondu à temps et le client a peut-être été débité. Contrôlez la référence chez Waafi avant de lui répondre.</p>
      </div>
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0" role="group" aria-label="Filtrer par statut">
        {[['', 'Tous'], ...Object.entries(STATUS).map(([key, [label]]) => [key, label])].map(([key, label]) => (
          <button key={key} type="button" className="chip" aria-pressed={status === key} onClick={() => setParams(key ? { status: key } : {}, { replace: true })}>{label}</button>
        ))}
      </div>
      {payments === null ? <div className="h-48 animate-pulse rounded-2xl bg-secondary" role="status" aria-label="Chargement" /> : payments.length ? (
        <div className="surface overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-[15px]">
            <thead><tr className="border-b border-border text-sm text-muted-foreground">{['Date', 'Référence', 'Service', 'Compte débité', 'Montant', 'Statut'].map((label) => <th key={label} scope="col" className="px-4 py-3 font-semibold">{label}</th>)}</tr></thead>
            <tbody className="divide-y divide-border">
              {payments.map((payment) => {
                const [label, badge] = STATUS[payment.status] || [payment.status, 'badge-neutral'];
                return (
                  <tr key={payment.reference_id}>
                    <td className="whitespace-nowrap px-4 py-3">{formatDateTime(payment.created_at)}</td>
                    <td className="break-all px-4 py-3 text-sm">{payment.reference_id}</td>
                    <td className="px-4 py-3">{SOURCES[payment.source] || payment.source}</td>
                    <td className="px-4 py-3">{payment.account_no || payment.payer_phone || 'Page WaafiPay'}</td>
                    <td className="amount px-4 py-3">{formatPrice(payment.amount)}</td>
                    <td className="px-4 py-3"><span className={`badge ${badge}`}>{label}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="surface p-8 text-center text-muted-foreground">{failure || (status ? 'Aucun paiement avec ce statut.' : 'Aucun paiement Waafi enregistré.')}</p>
      )}
    </div>
  );
};

export default AdminPayments;
