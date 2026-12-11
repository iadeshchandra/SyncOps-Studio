import { useEffect, lazy, Suspense } from 'react';
import type { ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider } from './lib/auth';
import { HireModalProvider, HireModalRoot } from './components/HireModal';
import ErrorBoundary from './components/ErrorBoundary';
import TawkChat from './components/TawkChat';
import Measurement from './components/Measurement';
// Install/update nudges are never above-the-fold critical — lazy so
// they stay out of the entry chunk (the SW registration in main.tsx
// still runs immediately via lib/pwa).
const PwaNudges = lazy(() => import('./components/PwaNudges'));
import { ClientProtectedRoute } from './components/ProtectedRoute';
import { AdminRoute } from './components/AdminRoute';
import ToolGate from './components/ToolGate';
import { useSiteConfig } from './lib/siteConfig';
import { recordEntryPage } from './lib/leads';
import Landing from './pages/Landing';
import Maintenance from './pages/Maintenance';

/**
 * Route-level code splitting: every page except the homepage (Landing)
 * and the maintenance screen loads as its own chunk, only when visited.
 * The Studio Console and client portal are the heaviest parts of the app
 * and no public visitor should ever download them.
 */
const Status = lazy(() => import('./pages/Status'));
const Terms = lazy(() => import('./pages/Terms'));
const Privacy = lazy(() => import('./pages/Privacy'));
const Labs = lazy(() => import('./pages/Labs'));
const Work = lazy(() => import('./pages/Work'));
const ProductDetail = lazy(() => import('./pages/ProductDetail'));
const Compare = lazy(() => import('./pages/Compare'));
const Notes = lazy(() => import('./pages/Notes'));
const NoteDetail = lazy(() => import('./pages/NoteDetail'));
const Login = lazy(() => import('./pages/Login'));
const ClientPortal = lazy(() => import('./pages/ClientPortal'));
const ClientDashboard = lazy(() => import('./pages/ClientDashboard'));
const ClientProfile = lazy(() => import('./pages/ClientProfile'));
const AuthAction = lazy(() => import('./pages/AuthAction'));
const Tools = lazy(() => import('./pages/Tools'));
const LostConversionsCalculator = lazy(() => import('./pages/tools/LostConversionsCalculator'));
const UtmBuilder = lazy(() => import('./pages/tools/UtmBuilder'));
const DatalayerValidator = lazy(() => import('./pages/tools/DatalayerValidator'));
const TrackingChecker = lazy(() => import('./pages/tools/TrackingChecker'));
const NotFound = lazy(() => import('./pages/NotFound'));
const ConsentModeTool = lazy(() => import('./pages/tools/ConsentModeTool'));
const SgtmCostEstimator = lazy(() => import('./pages/tools/SgtmCostEstimator'));
const SignalLeakageEstimator = lazy(() => import('./pages/tools/SignalLeakageEstimator'));
const PixelAuditor = lazy(() => import('./pages/tools/PixelAuditor'));
const OgPreviewGenerator = lazy(() => import('./pages/tools/OgPreviewGenerator'));
const ImageCompressor = lazy(() => import('./pages/tools/ImageCompressor'));
const RobotsSitemapGenerator = lazy(() => import('./pages/tools/RobotsSitemapGenerator'));
const DriveDownloadGenerator = lazy(() => import('./pages/tools/DriveDownloadGenerator'));
const QrGenerator = lazy(() => import('./pages/tools/QrGenerator'));
const Extensions = lazy(() => import('./pages/Extensions'));
const ExtensionDetail = lazy(() => import('./pages/ExtensionDetail'));
const ExtensionPrivacy = lazy(() => import('./pages/ExtensionPrivacy'));
const StudioConsole = lazy(() => import('./pages/StudioConsole'));
const About = lazy(() => import('./pages/About'));
const Contact = lazy(() => import('./pages/Contact'));
const CaseStudiesPage = lazy(() => import('./pages/CaseStudiesPage'));
const ServiceDetail = lazy(() => import('./pages/ServiceDetail'));
const ServicesIndex = lazy(() => import('./pages/ServicesIndex'));
const PinterestTracking = lazy(() => import('./pages/PinterestTracking'));
const PlatformTracking = lazy(() => import('./pages/PlatformTracking'));
const FaqPage = lazy(() => import('./pages/FaqPage'));
const Process = lazy(() => import('./pages/Process'));
const ForAgencies = lazy(() => import('./pages/ForAgencies'));
const Pricing = lazy(() => import('./pages/Pricing'));
const Quote = lazy(() => import('./pages/Quote'));
const Reviews = lazy(() => import('./pages/Reviews'));

/**
 * Hash-scroll restoration: links like `/#auditor` (used by the Compare
 * page and cross-page CTAs) must land on the section, not the page top.
 */
/** Branded stand-in shown for the split second a page chunk loads. */
function PageFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#020617]">
      <div className="animate-pulse font-mono text-xs uppercase tracking-[0.3em] text-emerald-300/70">
        SyncOps Studio
      </div>
    </div>
  );
}

function HashScroll() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const t = setTimeout(() => {
      document.querySelector(hash)?.scrollIntoView({ behavior: 'smooth' });
    }, 90);
    return () => clearTimeout(t);
  }, [pathname, hash]);
  return null;
}

/**
 * Global maintenance gate. When the owner enables maintenance mode in the
 * Studio Console, every public route renders the Maintenance page — except
 * the console path so the owner can always reach the console to turn it back off.
 */
function SiteGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { config } = useSiteConfig();
  // Maintenance never locks clients out of their own portal or the login
  // they need to reach it — the status page promises exactly that (nit 2).
  const clientPath =
    pathname === '/login' || pathname.startsWith('/client') || pathname.startsWith('/ekanto') || pathname.startsWith('/auth');
  if (config.maintenanceMode && !clientPath) {
    return <Maintenance />;
  }
  return <>{children}</>;
}

function LabsGate() {
  const { config } = useSiteConfig();
  if (config.enableLabs === false) return <Navigate to="/" replace />;
  return <Labs />;
}

export default function App() {
  // Entry-page attribution: remember the first path this browser
  // session landed on, so a lead captured later can say which page
  // brought the visitor in (see getEntryPage in lib/leads.ts). Runs
  // once at the shell, before any route renders; set-once per session.
  useEffect(() => {
    recordEntryPage();
  }, []);
  return (
    <BrowserRouter>
      <AuthProvider>
        <HireModalProvider>
          <HashScroll />
          <TawkChat />
          <Measurement />
          <SiteGate>
            <Suspense fallback={<PageFallback />}>
            <ErrorBoundary>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/status" element={<Status />} />
              <Route path="/labs" element={<LabsGate />} />
              <Route path="/work" element={<Work />} />
              <Route path="/work/:slug" element={<ProductDetail />} />
              <Route path="/compare" element={<Compare />} />
              <Route path="/terms" element={<Terms />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/about" element={<About />} />
              <Route path="/contact" element={<Contact />} />
              <Route path="/case-studies" element={<CaseStudiesPage />} />
              <Route path="/services/pinterest-tracking" element={<PinterestTracking />} />
              <Route path="/services/meta-tracking" element={<PlatformTracking platformId="meta" />} />
              <Route path="/services/tiktok-tracking" element={<PlatformTracking platformId="tiktok" />} />
              <Route path="/services/snapchat-tracking" element={<PlatformTracking platformId="snapchat" />} />
              <Route path="/services/google-tracking" element={<PlatformTracking platformId="google" />} />
              <Route path="/services/microsoft-tracking" element={<PlatformTracking platformId="microsoft" />} />
              <Route path="/services/x-tracking" element={<PlatformTracking platformId="x" />} />
              <Route path="/services/reddit-tracking" element={<PlatformTracking platformId="reddit" />} />
              <Route path="/services" element={<ServicesIndex />} />
              <Route path="/services/:lineId" element={<ServiceDetail />} />
              <Route path="/faq" element={<FaqPage />} />
              <Route path="/process" element={<Process />} />
              <Route path="/for-agencies" element={<ForAgencies />} />
              <Route path="/pricing" element={<Pricing />} />
              <Route path="/quote" element={<Quote />} />
              <Route path="/tools" element={<Tools />} />
              <Route path="/tools/lost-conversions-calculator" element={<ToolGate slug="lost-conversions-calculator"><LostConversionsCalculator /></ToolGate>} />
              <Route path="/tools/utm-builder" element={<ToolGate slug="utm-builder"><UtmBuilder /></ToolGate>} />
              <Route path="/tools/datalayer-validator" element={<ToolGate slug="datalayer-validator"><DatalayerValidator /></ToolGate>} />
              <Route path="/tools/tracking-checker" element={<ToolGate slug="tracking-checker"><TrackingChecker /></ToolGate>} />
              <Route path="/tools/consent-mode-checker" element={<ToolGate slug="consent-mode-checker"><ConsentModeTool /></ToolGate>} />
              <Route path="/tools/sgtm-cost-estimator" element={<ToolGate slug="sgtm-cost-estimator"><SgtmCostEstimator /></ToolGate>} />
              <Route path="/tools/signal-leakage-estimator" element={<ToolGate slug="signal-leakage-estimator"><SignalLeakageEstimator /></ToolGate>} />
              <Route path="/tools/pixel-auditor" element={<ToolGate slug="pixel-auditor"><PixelAuditor /></ToolGate>} />
              <Route path="/tools/og-preview-generator" element={<ToolGate slug="og-preview-generator"><OgPreviewGenerator /></ToolGate>} />
              <Route path="/tools/image-compressor" element={<ToolGate slug="image-compressor"><ImageCompressor /></ToolGate>} />
              <Route path="/tools/robots-sitemap-generator" element={<ToolGate slug="robots-sitemap-generator"><RobotsSitemapGenerator /></ToolGate>} />
              <Route path="/tools/drive-download-generator" element={<ToolGate slug="drive-download-generator"><DriveDownloadGenerator /></ToolGate>} />
              <Route path="/tools/qr-generator" element={<ToolGate slug="qr-generator"><QrGenerator /></ToolGate>} />
              <Route path="/extensions" element={<Extensions />} />
              <Route path="/extensions/:slug" element={<ExtensionDetail />} />
              <Route path="/privacy/:slug" element={<ExtensionPrivacy />} />
              <Route path="/reviews" element={<Reviews />} />
              <Route path="/notes" element={<Notes />} />
              <Route path="/notes/:slug" element={<NoteDetail />} />
              <Route path="/login" element={<Login />} />
              <Route path="/auth/action" element={<AuthAction />} />
              <Route path="/client" element={<Navigate to="/client/login" replace />} />
              <Route path="/client/login" element={<Login />} />
              <Route
                path="/client/dashboard"
                element={
                  <ClientProtectedRoute>
                    <ClientDashboard />
                  </ClientProtectedRoute>
                }
              />
              <Route
                path="/client/profile"
                element={
                  <ClientProtectedRoute>
                    <ClientProfile />
                  </ClientProtectedRoute>
                }
              />
              <Route
                path="/client/portal/:id"
                element={
                  <ClientProtectedRoute>
                    <ClientPortal />
                  </ClientProtectedRoute>
                }
              />
              <Route
                path="/ekanto"
                element={
                  <AdminRoute>
                    <StudioConsole />
                  </AdminRoute>
                }
              />
              <Route path="*" element={<NotFound />} />
            </Routes>
            </ErrorBoundary>
            </Suspense>
          </SiteGate>
          <HireModalRoot />
          <Suspense fallback={null}>
            <PwaNudges />
          </Suspense>
        </HireModalProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
