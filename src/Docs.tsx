import { useEffect, useState } from "react";
import { BookOpen, Coins, ExternalLink, Gem, Layers3, ShoppingBag, Sparkles, Wallet } from "lucide-react";

type Section = {
  id: string;
  title: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
};

const sections: Section[] = [
  { id: "introduction", title: "Introduction", icon: BookOpen },
  { id: "tokens-and-objects", title: "Tokens & Objects", icon: Layers3 },
  { id: "rarities", title: "Rarities", icon: Gem },
  { id: "buying-selling", title: "Buying & Selling", icon: Coins },
  { id: "rewards", title: "ETH Rewards", icon: Sparkles },
  { id: "marketplace", title: "Marketplace", icon: ShoppingBag },
  { id: "object-lifecycle", title: "Object Lifecycle", icon: Wallet },
  { id: "faq", title: "FAQ", icon: BookOpen },
];

function Docs() {
  const [activeSection, setActiveSection] = useState<string>("introduction");

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveSection(entry.target.id);
          }
        }
      },
      { rootMargin: "-30% 0px -60% 0px", threshold: 0 },
    );
    sections.forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, []);

  return (
    <main className="docs-page">
      <header className="docs-nav" aria-label="UNICORE navigation">
        <div className="docs-nav-shell">
          <a className="docs-brand" href="/" aria-label="UNICORE home">
            <img src="/landing/logo-cutout.png" alt="" aria-hidden="true" />
            <span>UNICORE</span>
          </a>
          <nav className="docs-nav-links" aria-label="Sections">
            <a href="/">Home</a>
            <a href="/dashboard">Dashboard</a>
            <a href="/swap">Swap</a>
            <a href="/market">Market</a>
            <a href="/stats">Stats</a>
            <a className="is-active" href="/docs" aria-current="page">
              Docs
            </a>
          </nav>
          <div className="docs-nav-actions docs-nav-spacer" aria-hidden="true" />
        </div>
      </header>

      <section className="docs-hero" aria-label="Documentation overview">
        <div className="docs-hero-inner">
          <span className="eyebrow">Documentation</span>
          <h1>How Unicore works</h1>
          <p>
            Unicore is a 10,000-piece collectible reward economy built on Uniswap v4 hooks. This page
            covers everything a holder needs to know — what the objects are, how rewards flow, and how
            to trade peer-to-peer.
          </p>
        </div>
      </section>

      <div className="docs-shell">
        <aside className="docs-sidebar" aria-label="Table of contents">
          <ul className="docs-toc">
            {sections.map((s) => {
              const Icon = s.icon;
              return (
                <li key={s.id}>
                  <a href={`#${s.id}`} className={activeSection === s.id ? "is-active" : ""}>
                    <Icon size={14} strokeWidth={2.2} />
                    <span>{s.title}</span>
                  </a>
                </li>
              );
            })}
          </ul>
          <div className="docs-side-card">
            <span>Need help?</span>
            <p>Reach out via the official channels in the footer of every page.</p>
          </div>
        </aside>

        <article className="docs-content">
          <Section id="introduction" title="Introduction" eyebrow="Section 01">
            <p>
              Unicore is a fixed-supply ERC-20 token (10,000 total, 18 decimals) where every whole token
              you hold activates an on-chain collectible object — a Unicore. Each object has a rarity
              tier rolled at the moment of purchase, and that rarity controls how much of the
              protocol's ETH rewards the object earns for its holder.
            </p>
            <p>
              The reward stream comes from a flat 3% tax on every Uniswap v4 swap. Holders share that
              tax pool pro-rata by their objects' rarity weights. There are no emissions, no inflation,
              and no team token allocation taken from the supply — every Unicore in circulation has to
              be bought from the market, and every object minted is backed by exactly one whole token.
            </p>
            <Callout title="The big idea">
              You buy <strong>UNICORE</strong> on Uniswap. For each whole token you own, the protocol
              activates one Unicore object. Your active objects earn ETH from every trade.
            </Callout>
          </Section>

          <Section id="tokens-and-objects" title="Tokens & Objects" eyebrow="Section 02">
            <p>
              UNICORE is a normal ERC-20 token in every way that matters: it shows up in your wallet,
              swaps on Uniswap, and transfers like any other token. What makes it special is the layer
              the contract maintains alongside balances — the <strong>object registry</strong>.
            </p>
            <p>
              For every wallet, the contract tracks how many <em>whole</em> tokens it holds (i.e.{" "}
              <code>floor(balance / 1e18)</code>). That whole-token count is the wallet's
              <strong> active slot count</strong>. Each active slot holds a unique Unicore object with
              its own rarity, weight, generation, and asset id. Fractional balances are real and
              tradable, but they don't activate any object on their own.
            </p>
            <Definition
              term="Active slot"
              definition="A wallet position backed by exactly one whole UNICORE. Owning N whole tokens means N active slots."
            />
            <Definition
              term="Object (or Unicore)"
              definition="The on-chain collectible that fills an active slot. Each object has a unique tokenId, rarity, seed, and asset id."
            />
            <Definition
              term="Backing token"
              definition="The 1.0 UNICORE that backs each active object. Selling that token closes the object; transferring it via the marketplace moves the object intact."
            />
          </Section>

          <Section id="rarities" title="Rarities" eyebrow="Section 03">
            <p>
              Every newly minted Unicore is rolled into one of four rarity tiers. Rarer objects earn a
              larger share of every reward distribution — a <em>multiplier</em> on top of the base
              one-slot share. The odds and weights are baked into the contract:
            </p>
            <table className="docs-table">
              <thead>
                <tr>
                  <th>Rarity</th>
                  <th>Mint odds</th>
                  <th>Reward weight</th>
                  <th>Multiplier</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Common</td>
                  <td>65%</td>
                  <td>100</td>
                  <td>1.0x</td>
                </tr>
                <tr>
                  <td>Uncommon</td>
                  <td>20%</td>
                  <td>200</td>
                  <td>2.0x</td>
                </tr>
                <tr>
                  <td>Rare</td>
                  <td>10%</td>
                  <td>300</td>
                  <td>3.0x</td>
                </tr>
                <tr>
                  <td>Mythic</td>
                  <td>5%</td>
                  <td>500</td>
                  <td>5.0x</td>
                </tr>
              </tbody>
            </table>
            <p>
              Randomness is sourced fresh on every swap. The hook stamps a new entropy value each time
              someone trades, so two purchases that land in the same block can produce different
              rarities — the seed is a function of market activity, not just block timing.
            </p>
          </Section>

          <Section id="buying-selling" title="Buying & Selling" eyebrow="Section 04">
            <p>
              UNICORE trades on a single Uniswap v4 pool: <strong>ETH / UNICORE</strong>. You buy and
              sell on{" "}
              <a href="https://app.uniswap.org" target="_blank" rel="noreferrer">
                app.uniswap.org
              </a>{" "}
              like any other token — paste the contract address, set your amount, sign.
            </p>
            <p>
              Behind the scenes, every swap pays a flat <strong>3% protocol tax</strong> on the
              ETH-side of the trade. That tax goes to the reward distributor and gets paid out pro-rata
              to active object holders. The Uniswap LP fee is on top of the protocol tax (standard 0.3%
              tier), so a typical buy or sell pays ~3.3% in total fees.
            </p>
            <Callout title="Slot lifecycle">
              <strong>Buy crosses a whole-token threshold</strong> → a new object is minted to the
              buyer with a fresh rarity roll.
              <br />
              <strong>Sell drops below a whole-token threshold</strong> → the lowest-indexed object
              closes. Its rarity, image, and tokenId are gone forever; the token itself returns to the
              pool.
            </Callout>
          </Section>

          <Section id="rewards" title="ETH Rewards" eyebrow="Section 05">
            <p>
              The 3% tax on every swap accumulates as ETH inside the protocol. When the hook's{" "}
              <code>normalize()</code> function is called (anyone can call it — usually a small keeper
              service), all accumulated ETH is pushed to the token's reward distributor.
            </p>
            <p>
              The distributor uses an accumulator-style accounting: each user's accrued reward is
              proportional to <strong>their active rarity weight</strong> divided by the total weight
              across all holders. A wallet with one Mythic (weight 500) earns five times what a wallet
              with one Common (weight 100) earns from the same distribution.
            </p>
            <p>
              Rewards are paid in <strong>native ETH</strong>. To withdraw, head to your dashboard and
              click <strong>Withdraw rewards</strong>. The function pulls every pending wei into the
              wallet that calls it. If you'd like to send rewards to a different address (for example,
              a cold wallet), use <code>withdrawRewardsTo(address)</code>.
            </p>
            <Callout title="No claim button required, but we provide one">
              Rewards are settled automatically the moment your slot count changes (e.g. when you buy
              or sell). You don't have to do anything to <em>accrue</em>. You only need to call
              <code> withdrawRewards</code> when you actually want the ETH in your wallet.
            </Callout>
          </Section>

          <Section id="marketplace" title="Marketplace" eyebrow="Section 06">
            <p>
              The Unicore marketplace lets you sell and buy specific objects peer-to-peer for fixed ETH
              prices, without losing the object's identity to a Uniswap sell. It works like a
              traditional NFT marketplace, but tightly integrated with the token: a sale moves both the
              object <em>and</em> its 1 backing UNICORE atomically.
            </p>

            <h3>Selling an object</h3>
            <ol>
              <li>
                <strong>One-time approval.</strong> Call{" "}
                <code>token.setUnicoreOperator(marketplace, true)</code>. This lets the marketplace
                pull objects from your wallet on demand. Without this approval, listing fails.
              </li>
              <li>
                <strong>List.</strong> Call <code>marketplace.list(tokenId, priceWei)</code> — pick the
                exact object id and an ETH price. The object stays in your wallet (no escrow); you
                continue earning rewards on it while it's listed.
              </li>
              <li>
                <strong>(Optional) Update price or cancel.</strong> Use{" "}
                <code>marketplace.updatePrice</code> or <code>marketplace.cancel</code> any time before
                a buyer fills.
              </li>
            </ol>

            <h3>Buying an object</h3>
            <ol>
              <li>
                Call <code>marketplace.buy(tokenId, maxPrice)</code> with{" "}
                <code>{`{ value: price }`}</code>.
              </li>
              <li>
                The contract pulls the object from the seller, sends 3% to the marketplace fee wallet,
                forwards 97% to the seller, and refunds any overpayment back to you.
              </li>
              <li>
                Your wallet now holds the object and 1 backing UNICORE — the rarity, seed, and asset id
                travel with it intact.
              </li>
            </ol>
            <Callout title="Slippage protection">
              The <code>maxPrice</code> argument caps what you're willing to pay. If a seller bumps the
              listing price between your view and your tx landing, the call cleanly reverts instead of
              charging you more.
            </Callout>

            <h3>Marketplace fee</h3>
            <p>
              A flat <strong>3%</strong> of every sale goes to the team fee wallet. The remaining 97%
              goes to the seller. The fee wallet and percentage are immutable — set in the constructor
              and locked at deploy.
            </p>
          </Section>

          <Section id="object-lifecycle" title="Object Lifecycle" eyebrow="Section 07">
            <p>
              Objects can move between wallets in three different ways, and the right one depends on
              what you actually want to happen:
            </p>
            <ul className="docs-checklist">
              <li>
                <strong>Plain ERC-20 transfer (or Uniswap sell).</strong> Reduces your whole-token
                count. Surplus objects either move to the recipient (if they have whole-token capacity)
                or get burned. Selling on Uniswap always burns the object — the pool can't hold
                objects.
              </li>
              <li>
                <strong>
                  <code>transferUnicore(to, tokenId)</code>.
                </strong>{" "}
                Moves a specific object plus its 1 backing token together to another wallet. Rarity,
                seed, and identity are preserved.
              </li>
              <li>
                <strong>Marketplace buy.</strong> Object moves to buyer atomically with payment.
                Identity preserved.
              </li>
            </ul>
            <Definition
              term="Burn"
              definition="When an object is closed (e.g. by a Uniswap sell), its rarity and tokenId are gone forever. The 1.0 UNICORE that backed it returns to circulation — total token supply is fixed at 10,000 and never decreases."
            />
            <Definition
              term="Move (Unipeg-style)"
              definition="When you send a whole-number transfer to another holder, surplus objects move to them rather than burning. Total live object count is unchanged."
            />
          </Section>

          <Section id="faq" title="FAQ" eyebrow="Section 08">
            <Faq question="If I sell 1 UNICORE on Uniswap, do I lose my rarity?">
              Yes — the lowest-indexed active object on your wallet is closed. Its rarity, seed, and
              image are gone. Use <code>transferUnicore</code> or the marketplace if you want the
              object to survive.
            </Faq>
            <Faq question="Can I buy an existing rare object instead of rolling for one?">
              Yes. The marketplace exists for exactly this reason — pick the specific tokenId you want,
              pay the seller's price.
            </Faq>
            <Faq question="Do I have to do anything to claim rewards?">
              Rewards accrue automatically as soon as you hold an active object. You only need to click
              <strong> Withdraw rewards</strong> on the dashboard when you want the ETH paid out.
            </Faq>
            <Faq question="How do I list my Unicore on OpenSea?">
              Unicore the token is a hybrid (ERC-20 + on-chain object layer), not an ERC-721, so it isn't
              directly listable on OpenSea. We've deployed a thin ERC-721 wrapper that lets you do it from
              the dashboard. Open one of your cores in the dashboard's object modal, type a price, and
              click <strong>List on OpenSea</strong>. Three signatures: approve the wrapper (once per
              wallet), wrap the core, sign the Seaport listing. Earnings keep flowing while wrapped —
              settled to you on every transfer (including the OpenSea sale itself).
            </Faq>
            <Faq question="What happens if I send a token to a contract address?">
              Same rule as any ERC-20: the contract had better know how to handle UNICORE balances.
              Object slots are still managed normally — if the contract is the LP wallet (configured at
              deploy) it never gets object mints. Otherwise it gets surplus objects via the standard
              transfer path.
            </Faq>
          </Section>
        </article>
      </div>

      <footer className="docs-footer" aria-label="Footer">
        <div className="docs-footer-shell">
          <span>UNICORE — On-Chain Object Reward Protocol</span>
          <nav>
            <a href="/dashboard">Dashboard</a>
            <a href="/swap">Swap</a>
            <a href="/market">Market</a>
            <a href="/stats">Stats</a>
            <a href="/docs">Docs</a>
            <a href="https://x.com/unicorev4" target="_blank" rel="noreferrer">
              X / Twitter <ExternalLink size={11} strokeWidth={2.2} />
            </a>
            <a href="https://t.me/unicorev4" target="_blank" rel="noreferrer">
              Telegram <ExternalLink size={11} strokeWidth={2.2} />
            </a>
            <a href="https://github.com/Unicore/V4RP" target="_blank" rel="noreferrer">
              GitHub <ExternalLink size={11} strokeWidth={2.2} />
            </a>
          </nav>
        </div>
      </footer>
    </main>
  );
}

function Section({
  id,
  title,
  eyebrow,
  children,
}: {
  id: string;
  title: string;
  eyebrow: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="docs-section">
      <div className="docs-section-head">
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
      </div>
      <div className="docs-section-body">{children}</div>
    </section>
  );
}

function Callout({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <aside className="docs-callout" role="note">
      <strong>{title}</strong>
      <div>{children}</div>
    </aside>
  );
}

function Definition({ term, definition }: { term: string; definition: string }) {
  return (
    <div className="docs-definition">
      <dt>{term}</dt>
      <dd>{definition}</dd>
    </div>
  );
}

function Faq({ question, children }: { question: string; children: React.ReactNode }) {
  return (
    <details className="docs-faq">
      <summary>{question}</summary>
      <div>{children}</div>
    </details>
  );
}

export default Docs;
