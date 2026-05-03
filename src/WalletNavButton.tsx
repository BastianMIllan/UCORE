// Shared connect/disconnect nav button. Both Dashboard and Market render the SAME
// component so the visual + behavior is identical: same 3-state ternary (wrong-network /
// connected / not-connected), same dropdown with Disconnect, same outside-click handling.
//
// Page-specific styling lives in dashboard-world.css (.wallet-button) and market.css
// (.market-connect) — switched by `variant`. The shared classes (nav-connect-button,
// connected, wallet-menu*) stay constant.

import { useEffect, useRef, useState } from "react";
import { LogOut, Wallet, Zap } from "lucide-react";
import { shortAddress } from "./useWallet";

type Variant = "dashboard" | "market";

const variantClass: Record<Variant, string> = {
  dashboard: "wallet-button nav-connect-button",
  market: "market-connect nav-connect-button",
};

type Props = {
  variant: Variant;
  account: string;
  correctNetwork: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onSwitchChain: () => void;
};

export function WalletNavButton({
  variant,
  account,
  correctNetwork,
  onConnect,
  onDisconnect,
  onSwitchChain,
}: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (anchorRef.current && !anchorRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const baseClass = variantClass[variant];
  const connected = Boolean(account);

  return (
    <div className="wallet-menu-anchor" ref={anchorRef}>
      {connected && !correctNetwork ? (
        <button className={baseClass} type="button" onClick={onSwitchChain}>
          <Zap size={14} strokeWidth={2.2} />
          <span>Mainnet</span>
        </button>
      ) : connected ? (
        <button
          className={`${baseClass} connected`}
          type="button"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <Wallet size={14} strokeWidth={2.2} />
          <span>{shortAddress(account)}</span>
        </button>
      ) : (
        <button className={baseClass} type="button" onClick={onConnect}>
          <Wallet size={14} strokeWidth={2.2} />
          <span>Connect</span>
        </button>
      )}
      {menuOpen && connected && (
        <div className="wallet-menu" role="menu">
          <button
            type="button"
            role="menuitem"
            className="wallet-menu-item"
            onClick={() => {
              setMenuOpen(false);
              onDisconnect();
            }}
          >
            <LogOut size={14} strokeWidth={2.2} />
            <span>Disconnect</span>
          </button>
        </div>
      )}
    </div>
  );
}
