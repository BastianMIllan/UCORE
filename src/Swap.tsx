import { useCallback, useMemo, useState } from "react";
import { ArrowRight, Check, Copy, ExternalLink, Wallet } from "lucide-react";
import { CONTRACTS } from "./contracts";
import { shortAddress, useWallet } from "./useWallet";

// Pull token address from the single source of truth (contracts.ts) so a redeploy
// only requires updating one constant — Uniswap link, Etherscan link, and the
// copy-to-clipboard chip all stay in sync.
const SWAP_TOKEN_ADDRESS = CONTRACTS.token;
const UNISWAP_URL = `https://app.uniswap.org/swap?inputCurrency=ETH&outputCurrency=${SWAP_TOKEN_ADDRESS}`;
const ETHERSCAN_URL = `https://etherscan.io/token/${SWAP_TOKEN_ADDRESS}`;

function Swap() {
  const wallet = useWallet();
  const { account, connect, metaMask } = wallet;
  const [copied, setCopied] = useState(false);

  const connected = Boolean(account);

  const walletLabel = useMemo(() => {
    if (!connected) return "Connect";
    return shortAddress(account);
  }, [account, connected]);

  const handleWalletAction = useCallback(async () => {
    try {
      if (!connected) await connect(metaMask);
    } catch {
      // Wallet dismissal or missing wallet; keep the page quiet.
    }
  }, [connect, connected, metaMask]);

  const copyToken = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(SWAP_TOKEN_ADDRESS);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }, []);

  return (
    <main className="swap-page">
      <header className="swap-nav" aria-label="UNICORE swap navigation">
        <div className="swap-nav-shell">
          <a className="swap-brand" href="/" aria-label="UNICORE home">
            <img src="/landing/logo-cutout.png" alt="" aria-hidden="true" />
            <span>UNICORE</span>
          </a>
          <nav className="swap-nav-links" aria-label="Sections">
            <a href="/">Home</a>
            <a href="/dashboard">Dashboard</a>
            <a className="is-active" href="/swap" aria-current="page">
              Swap
            </a>
            <a href="/market">Market</a>
            <a href="/stats">Stats</a>
            <a href="/docs">Docs</a>
          </nav>
          <div className="swap-nav-actions">
            <button className="swap-connect nav-connect-button" type="button" onClick={handleWalletAction}>
              <Wallet size={14} strokeWidth={2.2} />
              <span>{walletLabel}</span>
            </button>
          </div>
        </div>
      </header>

      <section className="swap-hero" aria-label="Buy UNICORE on Uniswap">
        <div className="swap-hero-art" aria-hidden="true">
          <img src="/landing/mythic-cosmic.png" alt="" />
          <img src="/landing/ref-rare.png" alt="" />
          <img src="/landing/core-garden.png" alt="" />
          <img src="/landing/mythic-slime.png" alt="" />
        </div>

        <div className="swap-panel">
          <span className="swap-eyebrow">Swap</span>
          <h1>Buy UNICORE on Uniswap</h1>
          <p>
            Token and network are already set. Open Uniswap, confirm the amount, and your UNICORE arrives in your wallet.
          </p>

          <dl className="swap-details">
            <div>
              <dt>Token</dt>
              <dd>
                <span>{SWAP_TOKEN_ADDRESS}</span>
                <button type="button" onClick={copyToken} aria-label="Copy UNICORE token address">
                  {copied ? <Check size={13} strokeWidth={2.4} /> : <Copy size={13} strokeWidth={2.2} />}
                </button>
              </dd>
            </div>
            <div>
              <dt>Pair</dt>
              <dd>ETH → UNICORE</dd>
            </div>
          </dl>

          <div className="swap-actions">
            <a className="swap-primary" href={UNISWAP_URL} target="_blank" rel="noreferrer">
              Open Uniswap
              <ArrowRight size={15} strokeWidth={2.3} />
            </a>
            <a className="swap-secondary" href={ETHERSCAN_URL} target="_blank" rel="noreferrer">
              Contract
              <ExternalLink size={13} strokeWidth={2.2} />
            </a>
          </div>

          <p className="swap-note">Your dashboard updates automatically once the swap is confirmed.</p>
        </div>
      </section>
    </main>
  );
}

export default Swap;
