import { Suspense, lazy, useEffect } from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { Toaster } from "./components/ui/sonner";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { CartProvider } from "./context/CartContext";
import { StaffAuthProvider } from "./context/StaffAuthContext";
import Seo from "./components/Seo";
import { LogoMark } from "./components/brand/Logo";
import { isPrerender } from "./lib/api";

// Public pages stay eagerly imported: react-snap prerenders them, and a
// deferred chunk would leave the prerendered HTML out of step with
// hydration.
import HomePage from "./pages/HomePage";
import EventsPage from "./pages/EventsPage";
import EventDetailPage from "./pages/EventDetailPage";
import TrainBookingPage from "./pages/TrainBookingPage";
import FerryBookingPage from "./pages/FerryBookingPage";
import LegalPage from "./pages/LegalPage";
import NotFoundPage from "./pages/NotFoundPage";
import OrganisersPage from "./pages/OrganisersPage";
import HelpPage from "./pages/HelpPage";
import AboutPage from "./pages/AboutPage";

// Layout
import MainLayout from "./layouts/MainLayout";

// Account and purchase screens: never prerendered, so they can wait. One chunk,
// fetched ahead of time once the home page is idle (see AppRoutes).
const loadAccount = {
  auth: () => import(/* webpackChunkName: "account" */ "./pages/AuthPage"),
  cart: () => import(/* webpackChunkName: "account" */ "./pages/CartPage"),
  checkout: () => import(/* webpackChunkName: "account" */ "./pages/CheckoutPage"),
  result: () => import(/* webpackChunkName: "account" */ "./pages/PaymentResultPage"),
  ticket: () => import(/* webpackChunkName: "account" */ "./pages/TicketViewPage"),
  tickets: () => import(/* webpackChunkName: "account" */ "./pages/MyTicketsPage"),
  account: () => import(/* webpackChunkName: "account" */ "./pages/AccountPage"),
};
const AuthPage = lazy(loadAccount.auth);
const CartPage = lazy(loadAccount.cart);
const CheckoutPage = lazy(loadAccount.checkout);
const PaymentResultPage = lazy(loadAccount.result);
const TicketViewPage = lazy(loadAccount.ticket);
const MyTicketsPage = lazy(loadAccount.tickets);
const AccountPage = lazy(loadAccount.account);

// Admin area. These share one chunk name so the whole area arrives in a
// single request instead of nine: latency hurts more than bytes on 3G.
const AdminDashboard = lazy(() =>
  import(/* webpackChunkName: "admin" */ "./pages/admin/AdminDashboard")
);
const AdminEvents = lazy(() =>
  import(/* webpackChunkName: "admin" */ "./pages/admin/AdminEvents")
);
const AdminScanner = lazy(() =>
  import(/* webpackChunkName: "admin" */ "./pages/admin/AdminScanner")
);
const AdminOrganizers = lazy(() =>
  import(/* webpackChunkName: "admin" */ "./pages/admin/AdminOrganizers")
);
const AdminUsers = lazy(() =>
  import(/* webpackChunkName: "admin" */ "./pages/admin/AdminUsers")
);
const AdminTransactions = lazy(() =>
  import(/* webpackChunkName: "admin" */ "./pages/admin/AdminTransactions")
);
const AdminPayouts = lazy(() =>
  import(/* webpackChunkName: "admin" */ "./pages/admin/AdminPayouts")
);
const AdminSettings = lazy(() =>
  import(/* webpackChunkName: "admin" */ "./pages/admin/AdminSettings")
);
const AdminTransport = lazy(() =>
  import(/* webpackChunkName: "admin" */ "./pages/admin/AdminTransport")
);
const AdminPayments = lazy(() =>
  import(/* webpackChunkName: "admin" */ "./pages/admin/AdminPayments")
);
const AdminPartners = lazy(() =>
  import(/* webpackChunkName: "admin" */ "./pages/admin/AdminPartners")
);
const AdminLayout = lazy(() =>
  import(/* webpackChunkName: "admin" */ "./layouts/AdminLayout")
);

// Organizer area, one chunk.
const OrganizerDashboard = lazy(() =>
  import(/* webpackChunkName: "organizer" */ "./pages/organizer/OrganizerDashboard")
);
const OrganizerEvents = lazy(() =>
  import(/* webpackChunkName: "organizer" */ "./pages/organizer/OrganizerEvents")
);
const OrganizerPromoCodes = lazy(() =>
  import(/* webpackChunkName: "organizer" */ "./pages/organizer/OrganizerPromoCodes")
);
const OrganizerParticipants = lazy(() =>
  import(/* webpackChunkName: "organizer" */ "./pages/organizer/OrganizerParticipants")
);
const OrganizerFinances = lazy(() =>
  import(/* webpackChunkName: "organizer" */ "./pages/organizer/OrganizerFinances")
);
const OrganizerStaff = lazy(() =>
  import(/* webpackChunkName: "organizer" */ "./pages/organizer/OrganizerStaff")
);
const OrganizerLiveDashboard = lazy(() =>
  import(/* webpackChunkName: "organizer" */ "./pages/organizer/OrganizerLiveDashboard")
);
const TransportOrganizerDashboard = lazy(() =>
  import(/* webpackChunkName: "organizer" */ "./pages/organizer/TransportOrganizerDashboard")
);
const OrganizerLayout = lazy(() =>
  import(/* webpackChunkName: "organizer" */ "./layouts/OrganizerLayout")
);

// Scanners (staff and security), one chunk.
const StaffLoginPage = lazy(() =>
  import(/* webpackChunkName: "scanner" */ "./pages/staff/StaffLoginPage")
);
const StaffScannerPage = lazy(() =>
  import(/* webpackChunkName: "scanner" */ "./pages/staff/StaffScannerPage")
);
const ScannerPage = lazy(() =>
  import(/* webpackChunkName: "scanner" */ "./pages/ScannerPage")
);

// Shown while an area chunk is still on the wire, and while the session is
// being restored. Identical markup in both cases, so a slow connection does
// not flash one layout and then another.
const LoadingScreen = () => (
  <div className="flex min-h-[70vh] items-center justify-center" role="status">
    <LogoMark className="h-12 w-12 animate-pulse text-primary" />
    <span className="sr-only">Chargement</span>
  </div>
);

// Protected Route Component
const ProtectedRoute = ({ children, adminOnly = false, organizerOnly = false }) => {
  const { user, loading, isAdmin, isOrganizer } = useAuth();
  const { pathname, search } = useLocation();

  if (loading) {
    return <LoadingScreen />;
  }
  
  if (!user) {
    return <Navigate to={`/auth?next=${encodeURIComponent(pathname + search)}`} replace />;
  }
  
  // Admin only routes - STRICT: only admin role
  if (adminOnly && !isAdmin) {
    return <Navigate to="/" replace />;
  }
  
  // Organizer only routes - organizer OR admin can access
  if (organizerOnly && !isOrganizer) {
    return <Navigate to="/" replace />;
  }
  
  return children;
};

function RouteMetadata() {
  const location = useLocation();
  const pathname = location.pathname;
  const noIndexPrefixes = ["/admin", "/organizer", "/staff", "/controle"];
  const noIndexExact = ["/auth", "/cart", "/checkout", "/payment/result", "/my-tickets", "/compte", "/scan", "/transport-organizer"];
  const isNoIndex =
    noIndexExact.includes(pathname) ||
    noIndexPrefixes.some((prefix) => pathname.startsWith(prefix)) ||
    pathname.startsWith("/ticket/");

  if (!isNoIndex) {
    return null;
  }

  return (
    <Seo
      title="Espace privé"
      description="Section privée de D-BILLET."
      path={pathname}
      robots="noindex, nofollow, noarchive"
    />
  );
}

function AppRoutes() {
  // Offline, a chunk never fetched is a page that never opens. Bring the ticket
  // screens in while the network is there, once the page has settled.
  useEffect(() => {
    if (isPrerender) return undefined;
    const timer = setTimeout(() => loadAccount.ticket().catch(() => undefined), 4000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      <RouteMetadata />
      <Routes>
        {/* Public Routes */}
        <Route path="/" element={<MainLayout />}>
          <Route index element={<HomePage />} />
          <Route path="events" element={<EventsPage />} />
          <Route path="event/:id" element={<EventDetailPage />} />
          <Route path="events/:id/:slug" element={<EventDetailPage />} />
          <Route path="auth" element={<AuthPage />} />
          <Route path="train" element={<TrainBookingPage />} />
          <Route path="ferry" element={<FerryBookingPage />} />
          <Route path="ticket/:id" element={<TicketViewPage />} />
          <Route path="payment/result" element={<PaymentResultPage />} />
          <Route path="terms" element={<LegalPage page="terms" />} />
          <Route path="organisateurs" element={<OrganisersPage />} />
          <Route path="aide" element={<HelpPage />} />
          <Route path="a-propos" element={<AboutPage />} />
          <Route path="legal/:page" element={<LegalPage />} />
          <Route path="privacy" element={<Navigate to="/legal/privacy" replace />} />
        </Route>
        
        {/* Scanner - Separate Public App */}
        <Route path="/scan" element={<ScannerPage />} />
        
        {/* Protected User Routes */}
        <Route path="/" element={<ProtectedRoute><MainLayout /></ProtectedRoute>}>
          <Route path="cart" element={<CartPage />} />
          <Route path="checkout" element={<CheckoutPage />} />
          <Route path="my-tickets" element={<MyTicketsPage />} />
          <Route path="compte" element={<AccountPage />} />
        </Route>
        
        {/* Organizer Routes */}
        <Route path="/organizer" element={<ProtectedRoute organizerOnly><OrganizerLayout /></ProtectedRoute>}>
          <Route index element={<OrganizerDashboard />} />
          <Route path="events" element={<OrganizerEvents />} />
          <Route path="participants" element={<OrganizerParticipants />} />
          <Route path="promo-codes" element={<OrganizerPromoCodes />} />
          <Route path="finances" element={<OrganizerFinances />} />
          <Route path="staff" element={<OrganizerStaff />} />
        </Route>
        
        {/* Organizer Live Dashboard (Full Screen) */}
        <Route path="/organizer/live/:eventId" element={<ProtectedRoute organizerOnly><OrganizerLiveDashboard /></ProtectedRoute>} />
        
        {/* Transport Organizer Dashboard */}
        <Route path="/transport-organizer" element={<ProtectedRoute organizerOnly><TransportOrganizerDashboard /></ProtectedRoute>} />
        
        {/* Staff Routes - Separate Auth Context */}
        <Route path="/staff/login" element={<StaffAuthProvider><StaffLoginPage /></StaffAuthProvider>} />
        <Route path="/staff/scanner" element={<StaffAuthProvider><StaffScannerPage /></StaffAuthProvider>} />
        {/* The mission names this screen /controle; /staff/scanner is kept so
            existing bookmarks and the login redirect keep working. */}
        <Route path="/controle" element={<StaffAuthProvider><StaffScannerPage /></StaffAuthProvider>} />
        <Route path="/controle/login" element={<StaffAuthProvider><StaffLoginPage /></StaffAuthProvider>} />
        
        {/* Admin Routes */}
        <Route path="/admin" element={<ProtectedRoute adminOnly><AdminLayout /></ProtectedRoute>}>
          <Route index element={<AdminDashboard />} />
          <Route path="events" element={<AdminEvents />} />
          <Route path="users" element={<AdminUsers />} />
          <Route path="transactions" element={<AdminTransactions />} />
          <Route path="payments" element={<AdminPayments />} />
          <Route path="partners" element={<AdminPartners />} />
          <Route path="payouts" element={<AdminPayouts />} />
          <Route path="settings" element={<AdminSettings />} />
          <Route path="transport" element={<AdminTransport />} />
          <Route path="scanner" element={<AdminScanner />} />
          <Route path="organizers" element={<AdminOrganizers />} />
        </Route>
        
        {/* Unknown addresses keep the site navigation around them. */}
        <Route element={<MainLayout />}>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <CartProvider>
          <Suspense fallback={<LoadingScreen />}>
            <AppRoutes />
          </Suspense>
          <Toaster />
        </CartProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
