import {
  Monitor, BookOpen, Target, Send, LayoutDashboard, Users2, MessageSquare,
  UserCircle, Clapperboard, Sparkles, Video, Crown, Film,
  Brain, FileText, Trophy, Gift, Settings, Bell, BarChart3, Compass, Star, TrendingUp,
} from 'lucide-react';

/* ── Grouped desktop navigation ──
 * Shared by Sidebar (renders the rail) and ConsoleCommandPalette (the ⌘K
 * jump list). One structure, two consumers, zero drift. */
export const NAV_GROUPS = [
  {
    key: 'home',
    items: [
      { label: 'Home', path: '/dashboard', icon: LayoutDashboard, end: true },
      // Tape Review is the moat — the one thing we do that nobody else will.
      // It used to live inside the collapsed "AI Studio" accordion, so on
      // desktop the flagship feature was two taps behind a closed drawer
      // (mobile gives it a whole tab). Flat group = always visible, no
      // accordion, directly under Home.
      { label: 'Tape Review', path: '/dashboard/jericho?tab=tape', icon: Film },
    ],
  },
  {
    // The rest of the AI suite. These were already routed but never surfaced in
    // the desktop sidebar (they live in the mobile shell), so desktop/iPad web
    // users couldn't reach Compare Takes or Jericho. Tape Review graduated out
    // of this accordion — see the home group above.
    key: 'studio',
    label: 'AI Studio',
    icon: Sparkles,
    items: [
      { label: 'My Growth', path: '/dashboard/jericho', icon: Brain },
      { label: 'Scene Generator', path: '/dashboard/generator', icon: Clapperboard },
    ],
  },
  {
    key: 'practice',
    label: 'Practice',
    icon: BookOpen,
    items: [
      { label: 'Acting Coach', path: '/dashboard/cd-sim', icon: Monitor },
      { label: 'Scene Study', path: '/dashboard/scene-study', icon: BookOpen },
      { label: 'Scripts', path: '/dashboard/scripts', icon: FileText },
      { label: 'Self-Tapes', path: '/dashboard/self-tapes', icon: Video },
      { label: 'Progress', path: '/dashboard/progress', icon: TrendingUp },
      // Routed but linked from nowhere on desktop (mobile reaches it from the
      // Home teaser).
      { label: 'Craft Journey', path: '/dashboard/craft-journey', icon: Compass },
    ],
  },
  {
    key: 'connect',
    label: 'Connect',
    icon: Users2,
    items: [
      // P1-05: one reader surface (browse + interested-in-you); Green Room
      // stays as the conversations home. Marketplace returns with P4-02.
      { label: 'Readers', path: '/dashboard/readers', icon: Users2, badgeKey: 'find-a-reader' },
      { label: 'Green Room', path: '/dashboard/green-room', icon: MessageSquare },
      // Same story: starring a reader saved them to a page nothing linked to.
      { label: 'Favorites', path: '/dashboard/favorites', icon: Star },
    ],
  },
  {
    key: 'work',
    label: 'My Work',
    icon: Target,
    items: [
      // My Studio sits under My Work rather than Practice: for a studio client
      // these are sessions they PAID for, alongside auditions and submissions,
      // not a practice tool.
      { label: 'My Studio', path: '/dashboard/my-studio', icon: Clapperboard },
      { label: 'Audition Tracker', path: '/dashboard/auditions', icon: Target },
      { label: 'Submissions', path: '/dashboard/submissions', icon: Send },
      // /dashboard/reports was routed but listed nowhere — reachable only by
      // typing the URL. The charts want width, so this is its one home:
      // desktop nav. The mobile shell no longer registers the panel.
      { label: 'Reports', path: '/dashboard/reports', icon: BarChart3 },
    ],
  },
  {
    key: 'community',
    label: 'Community',
    icon: Trophy,
    items: [
      { label: 'Leaderboard', path: '/dashboard/leaderboard', icon: Trophy },
      { label: 'Invite Friends', path: '/dashboard/referral', icon: Gift },
    ],
  },
  {
    // V-02: the coach workspace lived in the deleted legacy side menu; coaches
    // need a way back to it once they leave for Settings or Home.
    key: 'coach',
    label: 'Coaching',
    icon: Users2,
    roles: ['coach'],
    items: [
      { label: 'Collaboration', path: '/collaboration', icon: Users2 },
    ],
  },
  {
    key: 'profile',
    items: [
      { label: 'My Profile', path: '/dashboard/profile', icon: UserCircle },
      { label: 'Subscription', path: '/dashboard/membership', icon: Crown },
      // V-02: the legacy header that carried Settings and the full
      // Notifications page is gone; the rail owns both.
      { label: 'Notifications', path: '/notifications', icon: Bell },
      { label: 'Settings', path: '/settings', icon: Settings },
    ],
  },
];

/* Groups visible to a role: a group with `roles` only shows for those roles.
 * Both consumers (Sidebar, ConsoleCommandPalette) filter through here. */
export const navGroupsForRole = (role) =>
  NAV_GROUPS.filter((group) => !group.roles || group.roles.includes(role));
