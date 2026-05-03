// Shared wallet helper. EIP-6963 + legacy injection discovery, account/chain
// state, and convenience getters for ethers BrowserProvider/Signer. Pure
// data/utility — no UI/JSX. Import what you need:
//
//   const w = useWallet();
//   w.account, w.chainId, w.providers, w.metaMask
//   await w.connect(w.metaMask)
//   await w.switchChain(MAINNET_CHAIN_HEX)
//   const provider = await w.getBrowserProvider()
//   const signer = await w.getSigner()

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ethers } from "ethers";

// Cross-page disconnect flag. Each page is a full reload (App.tsx routes by pathname),
// so React state can't carry across navigation. We need a localStorage flag that both
// Dashboard and Market check on mount before auto-hydrating from MetaMask.
const DISCONNECT_KEY = "unicore.wallet.disconnected";

export function isUserDisconnected(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage?.getItem(DISCONNECT_KEY) === "1";
  } catch {
    return false;
  }
}

export function setUserDisconnected(value: boolean): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    if (value) window.localStorage.setItem(DISCONNECT_KEY, "1");
    else window.localStorage.removeItem(DISCONNECT_KEY);
  } catch {
    // ignore (private mode / storage disabled)
  }
}

export type EthereumProvider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, handler: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
  isMetaMask?: boolean;
  isPhantom?: boolean;
  providers?: EthereumProvider[];
};

export type WalletProvider = {
  id: string;
  name: string;
  rdns?: string;
  icon?: string;
  provider: EthereumProvider;
};

declare global {
  interface Window {
    ethereum?: EthereumProvider;
  }
  interface WindowEventMap {
    "eip6963:announceProvider": CustomEvent<{
      info: { uuid: string; name: string; icon?: string; rdns?: string };
      provider: EthereumProvider;
    }>;
  }
}

function providerId(provider: EthereumProvider, fallback: string) {
  if (provider.isPhantom) return "app.phantom";
  if (provider.isMetaMask) return "io.metamask";
  return fallback;
}

// Mobile detection. Desktop browsers have MetaMask extension; mobile browsers
// don't. On mobile without injection we deep-link into MetaMask Mobile's in-app
// browser, which DOES have window.ethereum injected so the normal connect flow
// then works.
function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mobi|Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent,
  );
}

// Returns true if we already are inside a wallet's in-app browser (which would
// have injected window.ethereum). Distinguishes "connect failed" from "no wallet at all."
function hasInjectedProvider(): boolean {
  return typeof window !== "undefined" && Boolean(window.ethereum);
}

// Deep-link the current dApp URL into MetaMask Mobile's in-app browser. The URL
// scheme is `https://metamask.app.link/dapp/<host><path><query>` — MetaMask
// reads it, opens its mobile app, and navigates its in-app browser to the URL.
// Inside that browser, window.ethereum is injected and the rest of the flow is
// identical to desktop. Used as fallback when WalletConnect is not configured.
function openInMetaMaskMobile() {
  if (typeof window === "undefined") return;
  const { host, pathname, search } = window.location;
  const target = `https://metamask.app.link/dapp/${host}${pathname}${search}`;
  window.location.href = target;
}

// WalletConnect v2 — universal multi-wallet support. When the user has no
// injected provider (regular mobile Safari/Chrome, or desktop without an
// extension), we open WalletConnect's modal which lists 300+ wallets,
// each with a working deep-link or QR fallback. Lazy-loaded so the ~80KB
// of WC SDK only ships to users who actually need to connect.
//
// Project ID is set via Vite env var `VITE_WC_PROJECT_ID` (free signup at
// https://cloud.reown.com). If unset, we fall back to the MetaMask-only
// deep-link flow above so the site doesn't break before the env var lands.
const WC_PROJECT_ID = import.meta.env.VITE_WC_PROJECT_ID ?? "";

let wcProviderPromise: Promise<EthereumProvider> | null = null;

async function getWalletConnectProvider(): Promise<EthereumProvider | null> {
  if (!WC_PROJECT_ID) return null;
  if (wcProviderPromise) return wcProviderPromise;

  wcProviderPromise = (async () => {
    // Lazy import — keeps the package out of the initial bundle.
    const mod = await import("@walletconnect/ethereum-provider");
    const wc = await mod.EthereumProvider.init({
      projectId: WC_PROJECT_ID,
      chains: [1], // Ethereum mainnet only
      showQrModal: true, // Built-in modal handles wallet picker + QR + deep-links
      metadata: {
        name: "UNICORE",
        description: "On-Chain Object Reward Protocol",
        url: typeof window !== "undefined" ? window.location.origin : "https://ucore.art",
        icons: ["https://ucore.art/landing/logo-cutout.png"],
      },
      // Suggested wallets shown at the top of the modal (rest are auto-listed).
      qrModalOptions: {
        themeMode: "dark",
        themeVariables: {
          "--wcm-z-index": "9999",
        },
      },
    });
    return wc as unknown as EthereumProvider;
  })();
  return wcProviderPromise;
}

function providerName(provider: EthereumProvider, fallback = "Injected Wallet") {
  if (provider.isPhantom) return "Phantom";
  if (provider.isMetaMask) return "MetaMask";
  return fallback;
}

function collectLegacyProviders(): WalletProvider[] {
  const eth = window.ethereum;
  if (!eth) return [];
  const providers = eth.providers?.length ? eth.providers : [eth];
  return providers.map((provider, index) => ({
    id: providerId(provider, `legacy-${index}`),
    name: providerName(provider),
    provider,
  }));
}

function dedupe(providers: WalletProvider[]) {
  const seen = new Set<string>();
  return providers.filter((p) => {
    const key = `${p.rdns ?? p.id}:${p.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function findMetaMask(providers: WalletProvider[]) {
  return providers.find((p) => {
    const rdns = p.rdns?.toLowerCase() ?? "";
    const name = p.name.toLowerCase();
    return (
      rdns.includes("metamask") ||
      name.includes("metamask") ||
      (Boolean(p.provider.isMetaMask) && !p.provider.isPhantom)
    );
  });
}

export type WalletState = {
  account: string;
  chainId: bigint | null;
  providers: WalletProvider[];
  selectedProvider: EthereumProvider | null;
  metaMask?: WalletProvider;
  connect: (wallet?: WalletProvider, desiredChainHex?: string) => Promise<string>;
  disconnect: () => void;
  switchChain: (chainHex: string) => Promise<void>;
  getBrowserProvider: () => Promise<ethers.BrowserProvider>;
  getSigner: () => Promise<ethers.JsonRpcSigner>;
};

export function useWallet(): WalletState {
  const [account, setAccount] = useState("");
  const [chainId, setChainId] = useState<bigint | null>(null);
  const [providers, setProviders] = useState<WalletProvider[]>([]);
  const selectedRef = useRef<EthereumProvider | null>(null);

  const metaMask = useMemo(() => findMetaMask(providers), [providers]);

  const getInjected = useCallback(
    (explicit?: EthereumProvider): EthereumProvider => {
      const injected = explicit ?? selectedRef.current ?? metaMask?.provider ?? window.ethereum;
      if (!injected) throw new Error("No injected wallet found. Install or unlock MetaMask.");
      selectedRef.current = injected;
      return injected;
    },
    [metaMask],
  );

  const getBrowserProvider = useCallback(async () => {
    const injected = getInjected();
    return new ethers.BrowserProvider(injected);
  }, [getInjected]);

  const getSigner = useCallback(async () => {
    const provider = await getBrowserProvider();
    return provider.getSigner();
  }, [getBrowserProvider]);

  const connect = useCallback(
    async (wallet?: WalletProvider, desiredChainHex?: string) => {
      // Resolve the target provider with a four-step fallback:
      //   1. Explicit wallet passed in
      //   2. EIP-6963 advertised MetaMask
      //   3. Raw window.ethereum (covers MM Mobile / Trust / Rainbow / Coinbase
      //      in-app browsers — they all inject window.ethereum but their
      //      EIP-6963 announce timing varies and may not have fired yet by the
      //      time the user clicks Connect)
      //   4. WalletConnect modal (universal multi-wallet — covers regular
      //      mobile Safari/Chrome and desktop without extensions)
      //   5. As last resort, MetaMask Mobile deep-link (only if WalletConnect
      //      project ID isn't configured)
      let target: WalletProvider | undefined = wallet ?? metaMask;
      if (!target && typeof window !== "undefined" && window.ethereum) {
        const injected = window.ethereum;
        target = {
          id: providerId(injected, "window-ethereum"),
          name: providerName(injected),
          provider: injected,
        };
      }

      if (!target) {
        // Try WalletConnect first — it works for every wallet on every device.
        try {
          const wcProvider = await getWalletConnectProvider();
          if (wcProvider) {
            // Open WC modal. User picks a wallet → deep-link or QR → approve.
            // After connect resolves the wcProvider has accounts populated.
            await (wcProvider as unknown as { connect: () => Promise<void> }).connect();
            target = {
              id: "walletconnect",
              name: "WalletConnect",
              provider: wcProvider,
            };
          }
        } catch (err) {
          // WC connect failed (user closed modal, no wallet picked, etc.).
          // Don't throw — fall through to deep-link fallback.
          console.warn("[wallet] WalletConnect connect failed:", err);
        }
      }

      if (!target) {
        // No injected, no WalletConnect — last fallback.
        if (isMobileBrowser() && !hasInjectedProvider()) {
          openInMetaMaskMobile();
          return ""; // navigation away — caller's promise effectively suspends
        }
        throw new Error("No wallet found. Install MetaMask, or open this page inside a wallet's in-app browser.");
      }
      setUserDisconnected(false); // explicit reconnect clears the flag
      selectedRef.current = target.provider;
      const browserProvider = new ethers.BrowserProvider(target.provider);
      const accounts = (await browserProvider.send("eth_requestAccounts", [])) as string[];
      let network = await browserProvider.getNetwork();
      setAccount(accounts[0] ?? "");
      setChainId(network.chainId);
      // Single-click UX: if a desired chain was passed and we're not on it, auto-prompt
      // the switch right after connect. Two MetaMask popups, one user click.
      if (desiredChainHex) {
        const desired = BigInt(desiredChainHex);
        if (network.chainId !== desired) {
          try {
            await target.provider.request({
              method: "wallet_switchEthereumChain",
              params: [{ chainId: desiredChainHex }],
            });
            network = await browserProvider.getNetwork();
            setChainId(network.chainId);
          } catch {
            // user rejected the switch; nav button stays in wrong-network state.
          }
        }
      }
      return accounts[0] ?? "";
    },
    [metaMask],
  );

  const switchChain = useCallback(
    async (chainHex: string) => {
      const wallet = selectedRef.current ?? metaMask?.provider ?? window.ethereum;
      if (!wallet) throw new Error("No wallet available.");
      await wallet.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainHex }] });
    },
    [metaMask],
  );

  // Local-only disconnect: clears the app's view of the connection and persists the
  // intent to localStorage so the OTHER page (full-reload routing) doesn't auto-hydrate
  // back to connected on navigation. MetaMask itself still remembers the per-origin
  // approval — only the user can revoke that in MetaMask. Tries an EIP-2255
  // wallet_revokePermissions as a best-effort actual revocation; ignored if the wallet
  // doesn't support it.
  const disconnect = useCallback(() => {
    setUserDisconnected(true);
    setAccount("");
    setChainId(null);
    const provider = selectedRef.current ?? metaMask?.provider ?? window.ethereum;
    if (provider) {
      provider
        .request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] })
        .catch(() => {
          // older wallet that doesn't support EIP-2255; the localStorage flag is enough.
        });
    }
  }, [metaMask]);

  // EIP-6963 discovery + legacy fallback
  useEffect(() => {
    const announced = new Map<string, WalletProvider>();
    const sync = () => setProviders(dedupe([...announced.values(), ...collectLegacyProviders()]));
    const handle = (event: WindowEventMap["eip6963:announceProvider"]) => {
      announced.set(event.detail.info.uuid, {
        id: event.detail.info.uuid,
        name: event.detail.info.name,
        rdns: event.detail.info.rdns,
        icon: event.detail.info.icon,
        provider: event.detail.provider,
      });
      sync();
    };
    window.addEventListener("eip6963:announceProvider", handle);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    sync();
    return () => window.removeEventListener("eip6963:announceProvider", handle);
  }, []);

  // Hydrate already-connected wallet
  useEffect(() => {
    if (!metaMask) return;
    if (isUserDisconnected()) return; // user explicitly disconnected; honor across navigations
    const wallet = metaMask;
    let cancelled = false;
    (async () => {
      try {
        selectedRef.current = wallet.provider;
        const browserProvider = new ethers.BrowserProvider(wallet.provider);
        const accounts = (await browserProvider.send("eth_accounts", [])) as string[];
        const network = await browserProvider.getNetwork();
        if (cancelled) return;
        setChainId(network.chainId);
        if (accounts[0]) setAccount(accounts[0]);
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [metaMask]);

  // Watch account / chain changes
  useEffect(() => {
    const wallet = selectedRef.current ?? metaMask?.provider;
    if (!wallet?.on) return;
    const handleAccounts = (accounts: unknown) => {
      const list = Array.isArray(accounts) ? (accounts as string[]) : [];
      // Don't auto-repopulate after explicit disconnect; user must click Connect.
      if (isUserDisconnected() && list[0]) return;
      setAccount(list[0] ?? "");
    };
    const handleChain = (id: unknown) => {
      if (typeof id === "string") setChainId(BigInt(id));
    };
    wallet.on("accountsChanged", handleAccounts);
    wallet.on("chainChanged", handleChain);
    return () => {
      wallet.removeListener?.("accountsChanged", handleAccounts);
      wallet.removeListener?.("chainChanged", handleChain);
    };
  }, [metaMask]);

  return {
    account,
    chainId,
    providers,
    selectedProvider: selectedRef.current,
    metaMask,
    connect,
    disconnect,
    switchChain,
    getBrowserProvider,
    getSigner,
  };
}

// ---- formatters (also used by Dashboard / Market) ----

export function shortAddress(address: string) {
  if (!address) return "";
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function formatUnits(value: bigint, decimals = 18, places = 4) {
  const formatted = ethers.formatUnits(value, decimals);
  const [whole, fraction = ""] = formatted.split(".");
  if (places === 0) return whole;
  const trimmed = fraction.slice(0, places).replace(/0+$/, "");
  return trimmed ? `${whole}.${trimmed}` : whole;
}

export function weightToMultiplier(weight: number) {
  return `${(weight / 100).toFixed(1)}x`;
}

export function rarityName(r: number) {
  if (r === 4) return "Mythic";
  if (r === 3) return "Rare";
  if (r === 2) return "Uncommon";
  if (r === 1) return "Common";
  return "None";
}
