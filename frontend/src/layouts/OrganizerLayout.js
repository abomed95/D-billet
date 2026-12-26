import { CalendarDays, LayoutDashboard, ShieldCheck, Tag, Users, Wallet } from 'lucide-react';
import ConsoleLayout from './ConsoleLayout';

const ITEMS = [
  { path: '/organizer', icon: LayoutDashboard, label: "Vue d'ensemble" },
  { path: '/organizer/events', icon: CalendarDays, label: 'Événements' },
  { path: '/organizer/participants', icon: Users, label: 'Participants' },
  { path: '/organizer/staff', icon: ShieldCheck, label: 'Agents' },
  { path: '/organizer/promo-codes', icon: Tag, label: 'Codes promo' },
  { path: '/organizer/finances', icon: Wallet, label: 'Finances' },
].map((item) => ({ ...item, testId: `nav-${item.path.split('/')[2] || 'dashboard'}` }));

const OrganizerLayout = () => <ConsoleLayout title="Espace organisateur" home="/organizer" items={ITEMS} role="Organisateur" />;

export default OrganizerLayout;
