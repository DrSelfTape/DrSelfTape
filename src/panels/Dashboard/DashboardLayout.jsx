import { useEffect } from 'react'
import { Capacitor } from '@capacitor/core'
import { Outlet, useLocation } from 'react-router-dom'
import MobileApp from '../Mobile/MobileApp.jsx'
import ConsoleFrame from './ConsoleFrame.jsx'
import { useIsMobile } from '../../hooks/useIsMobile';
import { trackCampaignArrival } from '../../utils/communications';
import { clearCampaignNavigation, takeCampaignNavigation, CAMPAIGN_ROUTES } from '../../utils/communications';
import { useSelector } from 'react-redux';
// Styles every screen under this layout (rehearsal, review, the mobile shell).
// Lives here rather than App.css so it is not render-blocking at boot.
import '../../studio.css';

export default function DashboardLayout() {
  const isMobile = useIsMobile();
  const userId = useSelector(s => s.auth?.user?.id);
  const { search } = useLocation();
  useEffect(() => { trackCampaignArrival(search); }, [search]);

  useEffect(() => {
    if (isMobile) return;
    // Desktop web needs this bridge too: goUpgrade, the socket's match
    // auto-open and several CTAs only dispatch drst-navigate, and with no
    // listener here every one of them was a dead button in a browser.
    // iPad mounts this Outlet, not MobileApp's tab-event receiver. Bridge only
    // the library's review destination to BrowserRouter's history listener;
    // native navigate() cannot be relied on, and a reload would lose Redux's
    // selected recording before the review panel consumes it.
    // B-01 catch: only tape-review was bridged, so V-03's "Record a take",
    // the Green Room "Find a reader" CTA and audition push taps were dropped
    // on iPad. Map every mobile destination to its console route.
    const routeFor = ({ tab, panel, matchId } = {}) => {
      if (tab === 'tape-review') return '/dashboard/jericho?tab=tape';
      if (tab === 'home') return '/dashboard';
      if (tab === 'scenes') return '/dashboard/scene-study';
      if (tab === 'auditions') return '/dashboard/auditions';
      if (tab === 'connect' || tab === 'green-room' || panel === 'green-room') {
        return matchId ? `/dashboard/green-room/${matchId}` : '/dashboard/green-room';
      }
      const PANELS = {
        'find-a-reader': '/dashboard/readers', 'who-wants-to-read': '/dashboard/who-wants-to-read',
        favorites: '/dashboard/readers', submissions: '/dashboard/submissions', 'self-tapes': '/dashboard/self-tapes',
        jericho: '/dashboard/jericho', 'cd-sim': '/dashboard/cd-sim', 'craft-journey': '/dashboard/craft-journey',
        leaderboard: '/dashboard/leaderboard', scripts: '/dashboard/scripts', generator: '/dashboard/generator',
        membership: '/dashboard/membership', 'dash-profile': '/dashboard/profile', referral: '/dashboard/referral',
        marketplace: '/dashboard/marketplace', 'reader-profile': '/dashboard/readers',
        // My Studio is the paid-sessions surface. It was reachable on desktop
        // only; now that the mobile shell links it, the iPad bridge needs the
        // route too or the tap drops.
        'my-studio': '/dashboard/my-studio',
        progress: '/dashboard/progress',
      };
      return PANELS[panel] || CAMPAIGN_ROUTES[tab] || null;
    };
    const onNavigate = (event) => {
      const path = (event.detail?.campaign_id && CAMPAIGN_ROUTES[event.detail.tab]) || routeFor(event.detail);
      if (!path) return;
      if (event.detail?.campaign_id) clearCampaignNavigation();
      // A caller that also navigated itself must not leave two history entries.
      if (path === window.location.pathname + window.location.search) return;
      const previous = window.history.state || {};
      window.history.pushState({ ...previous, idx: (previous.idx || 0) + 1 }, '', path);
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    };
    window.addEventListener('drst-navigate', onNavigate);
    const pendingCampaign = Capacitor.isNativePlatform() ? takeCampaignNavigation(userId) : null;
    if (pendingCampaign) onNavigate({ detail: pendingCampaign });
    return () => window.removeEventListener('drst-navigate', onNavigate);
  }, [isMobile, userId]);

  if (isMobile) {
    return <MobileApp />;
  }

  // V-02: the chrome lives in ConsoleFrame so legacy routes share it.
  return (
    <ConsoleFrame>
      <Outlet />
    </ConsoleFrame>
  );
}
