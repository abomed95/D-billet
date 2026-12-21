import { Banknote, CalendarDays, CreditCard, Handshake, LayoutDashboard, ReceiptText, ScanLine, Settings, TrainFront, Users } from 'lucide-react';
import ConsoleLayout from './ConsoleLayout';

const ITEMS = [
  { path: '/admin', icon: LayoutDashboard, label: "Vue d'ensemble" },
  { path: '/admin/events', icon: CalendarDays, label: 'Événements' },
  { path: '/admin/transport', icon: TrainFront, label: 'Train et ferry' },
  { path: '/admin/transactions', icon: ReceiptText, label: 'Ventes' },
  { path: '/admin/payments', icon: CreditCard, label: 'Paiements' },
  { path: '/admin/payouts', icon: Banknote, label: 'Reversements' },
  { path: '/admin/users', icon: Users, label: 'Utilisateurs' },
  { path: '/admin/partners', icon: Handshake, label: 'Partenariats' },
  { path: '/admin/scanner', icon: ScanLine, label: 'Contrôle' },
  { path: '/admin/settings', icon: Settings, label: 'Réglages' },
].map((item) => ({ ...item, testId: `admin-nav-${item.path.split('/')[2] || 'home'}` }));

const AdminLayout = () => <ConsoleLayout title="Administration" home="/admin" items={ITEMS} role="Administrateur" />;

export default AdminLayout;
