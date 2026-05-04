import { useEffect, useRef } from "react";
import {
  ArrowRight,
  ArrowLeftRight,
  BarChart3,
  Coins,
  Compass,
  Images,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

type PillarId = "overview" | "rewards" | "objects" | "transfer" | "rarity" | "market" | "safety";

const protocolStats = [
  { label: "Supply", value: "10,000", note: "fixed ERC-20 units" },
  { label: "Object rule", value: "1:1", note: "one whole token, one on-chain object" },
  { label: "Hook", value: "v4", note: "Uniswap v4 hook captures activity" },
  { label: "Rewards", value: "3%", note: "hook-routed swap tax paid in ETH" },
];

const protocolFlow = [
  {
    label: "Buy",
    title: "Buy UNICORE",
    body: "Trade into the fixed-supply ERC-20 through the Uniswap v4 ETH/UNICORE hook pool.",
    icon: Coins,
  },
  {
    label: "Activate",
    title: "Open object slots",
    body: "Every whole token activates one unique on-chain object. Fractional dust stays fungible.",
    icon: Images,
  },
  {
    label: "Earn",
    title: "Receive ETH rewards",
    body: "The v4 hook captures swap activity as ETH. Rarity weight decides each holder's share.",
    icon: Sparkles,
  },
  {
    label: "Trade",
    title: "Move exact objects",
    body: "The marketplace transfers the selected object and its backing token together.",
    icon: ArrowLeftRight,
  },
];

const protocolCards = [
  {
    id: "overview" as PillarId,
    label: "Token model",
    title: "A simple token with a collectible layer.",
    icon: Compass,
    body: "UNICORE stays an ERC-20. Whole-token balances open object slots beside it; fractional balances remain normal tradable token dust.",
    meta: "10,000 supply",
  },
  {
    id: "rewards" as PillarId,
    label: "Reward model",
    title: "A Uniswap v4 hook turns swaps into rewards.",
    icon: Coins,
    body: "Each hook-mediated swap contributes a flat 3% ETH tax to the reward pool. Active objects split that pool by rarity weight.",
    meta: "Native ETH",
  },
  {
    id: "objects" as PillarId,
    label: "Object lifecycle",
    title: "The path you trade through matters.",
    icon: Images,
    body: "Uniswap v4 hook buys and sells change exposure and can open or close slots. The marketplace preserves a specific object's identity.",
    meta: "No reroll on market buys",
  },
  {
    id: "transfer" as PillarId,
    label: "Exact transfer",
    title: "The object and backing token move as one.",
    icon: ArrowLeftRight,
    body: "A listed sale transfers tokenId, rarity, seed, generation, asset id, and one backing UNICORE atomically to the buyer.",
    meta: "Identity preserved",
  },
  {
    id: "rarity" as PillarId,
    label: "Rarity weight",
    title: "Rarity is more than cosmetics.",
    icon: BarChart3,
    body: "Common, Uncommon, Rare, and Mythic objects carry 1x, 2x, 3x, and 5x reward weights inside the same ETH pool.",
    meta: "65 / 20 / 10 / 5",
  },
  {
    id: "safety" as PillarId,
    label: "Guardrails",
    title: "Predictable rules are part of the product.",
    icon: ShieldCheck,
    body: "No post-deploy inflation, no free rerolls, no transfer tax on plain ERC-20 moves, and no privileged keeper for reward normalization.",
    meta: "Fixed boundaries",
  },
];

const homeStats = [
  { label: "Supply", value: "10,000", note: "fixed at deployment" },
  { label: "Objects", value: "1:1", note: "one full token backs one object" },
  { label: "Rewards", value: "ETH", note: "funded by the 3% v4 hook tax" },
  { label: "Market", value: "Exact", note: "buyers choose the object" },
];

const homeCarouselTokens = [
  "mythic-08.webp",
  "rare-119.webp",
  "mythic-117.webp",
  "rare-136.webp",
  "mythic-132.webp",
  "mythic-222.webp",
  "rare-217.webp",
  "mythic-385.webp",
  "uncommon-816.webp",
  "mythic-450.webp",
  "common-1138.webp",
  "rare-793.webp",
];

const rarityTiers = [
  {
    name: "Common",
    odds: "65%",
    weight: "1x",
    image: "/landing/collection-tokens/common-01.webp",
    token: "common-01",
    description: "Clean base objects with simple outfits, light details, and the core UNICORE silhouette.",
  },
  {
    name: "Uncommon",
    odds: "20%",
    weight: "2x",
    image: "/landing/collection-tokens/uncommon-01.webp",
    token: "uncommon-01",
    description: "More personality, stronger accessories, and a visible step up in reward weight.",
  },
  {
    name: "Rare",
    odds: "10%",
    weight: "3x",
    image: "/landing/collection-tokens/rare-01.webp",
    token: "rare-01",
    description: "Higher-impact outfits and identity traits built for collectors choosing exact objects.",
  },
  {
    name: "Mythic",
    odds: "5%",
    weight: "5x",
    image: "/landing/collection-tokens/mythic-01.webp",
    token: "mythic-01",
    description: "Full-concept transformations with the highest reward weight in the collection.",
  },
];

const socialLinks = [
  { label: "X", href: "https://x.com/unicorev4", icon: "x" },
  { label: "Telegram", href: "https://t.me/unicorev4", icon: "telegram" },
  { label: "OpenSea", href: "https://opensea.io/collection/unicorev4", icon: "opensea" },
];

function Landing() {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      const el = videoRef.current;
      if (el) {
        const max = window.innerHeight * 0.9;
        const progress = Math.max(0, Math.min(1, window.scrollY / max));
        el.style.setProperty("--scroll-blur", `${(progress * 28).toFixed(1)}px`);
        el.style.setProperty("--scroll-brightness", (0.92 - progress * 0.42).toFixed(3));
        el.style.setProperty("--scroll-scale", (1 + progress * 0.04).toFixed(3));
      }
      frame = 0;
    };
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <main className="landing landing-simple">
      <video
        ref={videoRef}
        className="landing-bg-video"
        autoPlay
        loop
        muted
        playsInline
        poster="/landing/unicore-hero-poster.jpg"
        aria-hidden="true"
      >
        {/* Desktop (≥1280px): 1080p — AV1 preferred, MP4 fallback for Safari < 16 */}
        <source media="(min-width: 1280px)" src="/landing/unicore-hero-1080p.av1.webm" type='video/webm; codecs="av01.0.08M.08"' />
        <source media="(min-width: 1280px)" src="/landing/unicore-hero-1080p.mp4" type="video/mp4" />
        {/* Tablet (768–1279px): 720p */}
        <source media="(min-width: 768px)" src="/landing/unicore-hero-720p.av1.webm" type='video/webm; codecs="av01.0.08M.08"' />
        <source media="(min-width: 768px)" src="/landing/unicore-hero-720p.mp4" type="video/mp4" />
        {/* Mobile (<768px): 480p — phones on cellular pull only ~5 MB */}
        <source src="/landing/unicore-hero-480p.av1.webm" type='video/webm; codecs="av01.0.08M.08"' />
        <source src="/landing/unicore-hero-480p.mp4" type="video/mp4" />
      </video>
      <div className="landing-bg-veil" aria-hidden="true" />
      <header className="landing-nav" aria-label="UNICORE navigation">
        <div className="landing-nav-shell">
          <a className="landing-brand" href="/" aria-label="UNICORE home">
            <img src="/landing/logo-cutout.png" alt="" aria-hidden="true" />
            <span>UNICORE</span>
          </a>
          <nav className="landing-nav-links" aria-label="Sections">
            <a className="is-active" href="/" aria-current="page">
              Home
            </a>
            <a href="/dashboard">Dashboard</a>
            <a href="/swap">Swap</a>
            <a href="/market">Market</a>
            <a href="/stats">Stats</a>
            <a href="/docs">Docs</a>
          </nav>
          <div className="landing-nav-actions landing-nav-spacer" aria-hidden="true" />
        </div>
      </header>

      <section className="landing-hero" id="top" aria-label="UNICORE hero">
        <div className="landing-hero-inner">
          <div className="landing-hero-copy">
            <span className="landing-eyebrow">
              <i aria-hidden="true" />
              On-chain object reward protocol
            </span>
            <h1>UNICORE</h1>
            <p>Fixed supply. Live objects. Real rewards.</p>
            <div className="landing-hero-actions">
              <a className="landing-button primary" href="/dashboard">
                Open dashboard
                <ArrowRight size={15} strokeWidth={2.4} />
              </a>
              <a className="landing-button ghost" href="/market">
                Explore market
              </a>
            </div>
          </div>
        </div>

        <div className="landing-hero-socials" aria-label="UNICORE social links">
          {socialLinks.map((item) => (
            <a
              key={item.label}
              className="landing-hero-social-link"
              href={item.href}
              target="_blank"
              rel="noreferrer"
              aria-label={`UNICORE on ${item.label}`}
            >
              {item.icon === "x" ? (
                <span className="landing-x-logo" aria-hidden="true">
                  X
                </span>
              ) : item.icon === "opensea" ? (
                <img
                  className="landing-opensea-logo"
                  src="/landing/opensea-logo.svg"
                  alt=""
                  aria-hidden="true"
                />
              ) : (
                <Send size={17} strokeWidth={2.35} aria-hidden="true" />
              )}
            </a>
          ))}
        </div>

        <a className="landing-hero-scroll" href="#protocol" aria-label="Scroll to protocol">
          <span>Scroll</span>
          <i aria-hidden="true" />
        </a>
      </section>

      <section className="landing-home-stats" aria-label="UNICORE summary">
        {homeStats.map((stat) => (
          <div key={stat.label}>
            <span>{stat.label}</span>
            <strong>{stat.value}</strong>
            <small>{stat.note}</small>
          </div>
        ))}
      </section>

      <section className="landing-token-carousel" aria-label="UNICORE collection carousel">
        <div className="landing-token-carousel-track">
          {[...homeCarouselTokens, ...homeCarouselTokens].map((token, index) => (
            <a className="landing-token-carousel-card" href="/market" key={`${token}-${index}`}>
              <img src={`/landing/home-carousel/${token}`} alt="" aria-hidden="true" loading="lazy" />
            </a>
          ))}
        </div>
      </section>

      <section className="landing-section" id="protocol" aria-label="Protocol overview">
        <div className="landing-section-head">
          <span className="landing-eyebrow muted">— Protocol</span>
          <h2>
            One token. One on-chain object. <em>Real rewards.</em>
          </h2>
          <p>
            UNICORE is a fixed-supply token with live object slots attached to whole-token ownership. A
            Uniswap v4 hook sits beside the ETH/UNICORE pool, captures swap activity, and routes ETH into the
            reward system. Buy exposure through the hook pool; use the marketplace when you want a specific
            on-chain object to survive the trade.
          </p>
        </div>

        <div className="protocol-system">
          <div className="protocol-system-main">
            <div className="protocol-system-copy">
              <span className="protocol-kicker">Mechanism</span>
              <h3>The Uniswap v4 hook powers the object reward loop.</h3>
              <p>
                Each active on-chain object is backed by exactly one UNICORE. The hook turns pool activity into
                ETH rewards, and rarity controls how much weight each object has when rewards are distributed.
              </p>
            </div>
            <dl className="protocol-stat-strip">
              {protocolStats.map((stat) => (
                <div key={stat.label}>
                  <dt>{stat.label}</dt>
                  <dd>{stat.value}</dd>
                  <small>{stat.note}</small>
                </div>
              ))}
            </dl>
          </div>

          <ol className="protocol-flow" aria-label="UNICORE lifecycle">
            {protocolFlow.map((step, index) => {
              const Icon = step.icon;
              return (
                <li key={step.label}>
                  <div className="protocol-flow-icon">
                    <Icon size={16} strokeWidth={2.2} />
                  </div>
                  <span>{String(index + 1).padStart(2, "0")} / {step.label}</span>
                  <strong>{step.title}</strong>
                  <p>{step.body}</p>
                </li>
              );
            })}
          </ol>

          <section className="collection-inline" id="collection" aria-label="Collection preview">
            <div className="landing-section-head">
              <span className="landing-eyebrow muted">— Collection</span>
              <h2>
                Four rarity tiers. <em>One object system.</em>
              </h2>
              <p>
                Every whole UNICORE activates one on-chain object. Rarity is visual identity and protocol weight:
                the object you hold determines how strongly you share in hook-funded ETH rewards.
              </p>
            </div>

            <div className="collection-showcase">
              <div className="collection-system-card">
                <span className="collection-kicker">Object rarity</span>
                <h3>Rarity is both how an object looks and how it earns.</h3>
                <p>
                  New object slots roll into one of four tiers. The marketplace lets buyers target a specific
                  object, while the dashboard reads the same tier as reward weight.
                </p>
                <dl>
                  <div>
                    <dt>Tiers</dt>
                    <dd>4</dd>
                  </div>
                  <div>
                    <dt>Range</dt>
                    <dd>1x-5x</dd>
                  </div>
                  <div>
                    <dt>Supply</dt>
                    <dd>10k</dd>
                  </div>
                </dl>
              </div>

              <ul className="rarity-row" aria-label="Rarity tiers">
                {rarityTiers.map((tier) => (
                  <li className={`rarity-item rarity-${tier.name.toLowerCase()}`} key={tier.name}>
                    <figure>
                      <img src={tier.image} alt={`${tier.name} UNICORE object sample`} loading="lazy" />
                      <span>{tier.token}</span>
                    </figure>
                    <div className="rarity-item-meta">
                      <div className="rarity-title-row">
                        <h4>{tier.name}</h4>
                        <span>{tier.weight}</span>
                      </div>
                      <p>{tier.description}</p>
                      <dl>
                        <div>
                          <dt>Odds</dt>
                          <dd>{tier.odds}</dd>
                        </div>
                        <div>
                          <dt>Reward weight</dt>
                          <dd>{tier.weight}</dd>
                        </div>
                      </dl>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <div className="protocol-card-grid" aria-label="Protocol details">
            {protocolCards.map((card) => {
              const Icon = card.icon;
              return (
                <article className="protocol-card" key={card.id} id={`principle-${card.id}`}>
                  <div className="protocol-card-topline">
                    <div className="protocol-card-icon">
                      <Icon size={16} strokeWidth={2.2} />
                    </div>
                    <span>{card.label}</span>
                  </div>
                  <h3>{card.title}</h3>
                  <p>{card.body}</p>
                  <small>{card.meta}</small>
                </article>
              );
            })}
          </div>

          <div className="protocol-note">
            <span>Hook rule</span>
            <p>
              Uniswap v4 hook trades are for token exposure and reward funding. Marketplace trades are for
              exact on-chain objects. That distinction is the core of UNICORE: sell through the pool and a slot
              can close; buy through the market and the object moves intact with its backing token.
            </p>
          </div>
        </div>
      </section>

      <section className="landing-section landing-section-tight" aria-label="Get started">
        <div className="landing-cta-band">
          <span className="landing-eyebrow muted">— Get started</span>
          <h3>
            Open the dashboard or <em>browse exact objects</em> on the market.
          </h3>
          <div className="landing-cta-band-actions">
            <a className="landing-button primary" href="/dashboard">
              Open dashboard
              <ArrowRight size={15} strokeWidth={2.4} />
            </a>
            <a className="landing-button ghost" href="/market">
              Explore market
            </a>
          </div>
        </div>
      </section>

      <footer className="landing-footer" aria-label="Footer">
        <div className="landing-footer-inner">
          <div>
            <div className="landing-footer-brand">
              <img src="/landing/logo-cutout.png" alt="" aria-hidden="true" />
              <span>UNICORE</span>
            </div>
            <p className="landing-footer-tag">
              On-Chain Object Reward Protocol — built on Uniswap v4. Trading activity funds rewards.
            </p>
          </div>
          <div className="landing-footer-col">
            <h5>Product</h5>
            <a href="/dashboard">Dashboard</a>
            <a href="/swap">Swap</a>
            <a href="/market">Market</a>
            <a href="/stats">Stats</a>
            <a href="#protocol">Protocol</a>
          </div>
          <div className="landing-footer-col">
            <h5>Resources</h5>
            <a href="#protocol">How it works</a>
            <a href="#collection">Collection</a>
            <a href="/market">Listings</a>
          </div>
          <div className="landing-footer-col">
            <h5>Connect</h5>
            <a href="https://x.com/unicorev4" target="_blank" rel="noreferrer">
              X / Twitter
            </a>
            <a href="https://t.me/unicorev4" target="_blank" rel="noreferrer">
              Telegram
            </a>
          </div>
        </div>
        <div className="landing-footer-meta">
          <span>
            <i aria-hidden="true" />
            Ethereum mainnet
          </span>
          <span>© UNICORE — All rights reserved</span>
        </div>
      </footer>
    </main>
  );
}

export default Landing;
