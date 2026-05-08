import { Activity, BookOpen, Home, LayoutDashboard, Repeat, ShoppingBag, Swords } from "lucide-react";
import Arena from "./Arena";
import Docs from "./Docs";
import Dashboard from "./Dashboard";
import Landing from "./Landing";
import Market from "./Market";
import Stats from "./Stats";
import Swap from "./Swap";

const backgroundTokens = [
  "common-3337.webp",
  "common-6314.webp",
  "common-5029.webp",
  "common-1676.webp",
  "common-5766.webp",
  "uncommon-1968.webp",
  "common-3761.webp",
  "common-711.webp",
  "common-2210.webp",
  "common-5360.webp",
];

function FloatingTokenBackground() {
  return (
    <div className="app-token-field" aria-hidden="true">
      {backgroundTokens.map((token, index) => (
        <img
          className="app-token-float"
          src={`/landing/background-tokens/${token}`}
          alt=""
          decoding="async"
          draggable={false}
          key={token}
          style={{ animationDelay: `${index * -1.7}s` }}
        />
      ))}
    </div>
  );
}

/**
 * Mobile bottom navigation. Hidden on desktop via CSS (≥761px). Fixed to the bottom edge
 * with safe-area-inset padding so the iPhone home indicator doesn't overlap. Five tabs
 * keep the entire nav within thumb reach. The current route is highlighted via
 * `data-active` on the matching anchor.
 */
function MobileBottomNav({ currentPath }: { currentPath: string }) {
  const items = [
    { href: "/", label: "Home", icon: Home, match: (p: string) => p === "/" },
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, match: (p: string) => p.startsWith("/dashboard") },
    { href: "/swap", label: "Swap", icon: Repeat, match: (p: string) => p.startsWith("/swap") },
    { href: "/market", label: "Market", icon: ShoppingBag, match: (p: string) => p.startsWith("/market") },
    { href: "/arena", label: "Arena", icon: Swords, match: (p: string) => p.startsWith("/arena") },
    { href: "/stats", label: "Stats", icon: Activity, match: (p: string) => p.startsWith("/stats") },
    { href: "/docs", label: "Docs", icon: BookOpen, match: (p: string) => p.startsWith("/docs") },
  ];

  return (
    <nav className="mobile-bottom-nav" aria-label="Primary mobile navigation">
      <div className="mobile-bottom-nav-inner">
        {items.map(({ href, label, icon: Icon, match }) => {
          const active = match(currentPath);
          return (
            <a
              key={href}
              href={href}
              className="mobile-bottom-nav-item"
              data-active={active ? "true" : undefined}
              aria-current={active ? "page" : undefined}
              aria-label={label}
            >
              <Icon size={20} strokeWidth={active ? 2.4 : 2} aria-hidden="true" />
              <span>{label}</span>
            </a>
          );
        })}
      </div>
    </nav>
  );
}

function App() {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  const Page =
    path === "/dashboard"
      ? Dashboard
      : path === "/swap"
        ? Swap
        : path === "/market"
          ? Market
          : path === "/arena"
            ? Arena
            : path === "/stats"
              ? Stats
              : path === "/docs"
                ? Docs
                : Landing;
  return (
    <>
      <FloatingTokenBackground />
      <Page />
      <MobileBottomNav currentPath={path} />
    </>
  );
}

export default App;
