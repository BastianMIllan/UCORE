import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ethers } from "ethers";
import {
  Activity,
  BadgeCheck,
  Coins,
  Droplets,
  ExternalLink,
  Gauge,
  Gem,
  Layers3,
  Power,
  Tag,
  X,
} from "lucide-react";
import {
  CONTRACTS,
  CONTROLLER_ABI,
  DISTRIBUTOR_ABI,
  ERC20_ABI,
  HOOK_ABI,
  MARKETPLACE_ABI,
  MAINNET_CHAIN_HEX,
  MAINNET_CHAIN_ID,
  SLOT_REGISTRY_ABI,
  TOKEN_ABI,
  WRAPPED_UNICORE_ABI,
} from "./contracts";
import { isUserDisconnected, setUserDisconnected } from "./useWallet";
import { WalletNavButton } from "./WalletNavButton";

type LoadState = "idle" | "loading" | "ready" | "error";
type DashboardTab = "overview" | "objects" | "rewards";

type SlotView = {
  index: number;
  rarity: number;
  rarityName: string;
  weight: number;
  multiplier: string;
  generation: number;
  mintedAtBlock: string;
  tokenId: string;
  seed: string;
  assetId: string;
  active: boolean;
  imageUrl?: string;
  animationUrl?: string;
};

type DashboardData = {
  tokenBalance: string;
  totalSupply: string;
  maxSupply: string;
  wethBalance: string;
  pendingRewards: string;
  receivedRewards: string;
  totalDeposited: string;
  totalWithdrawn: string;
  activeSlots: number;
  liveObjects: string;
  dustUnits: string;
  activeWeight: number;
  userWeight: number;
  totalWeight: string;
  totalMinted: string;
  slots: SlotView[];
};

type EthereumProvider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, handler: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
  isMetaMask?: boolean;
  isPhantom?: boolean;
  providers?: EthereumProvider[];
};

type WalletProvider = {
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

const ZERO_DATA: DashboardData = {
  tokenBalance: "0",
  totalSupply: "0",
  maxSupply: "0",
  wethBalance: "0",
  pendingRewards: "0",
  receivedRewards: "0",
  totalDeposited: "0",
  totalWithdrawn: "0",
  activeSlots: 0,
  liveObjects: "0",
  dustUnits: "0",
  activeWeight: 0,
  userWeight: 0,
  totalWeight: "0",
  totalMinted: "0",
  slots: [],
};

const rarityMeta: Record<number, { name: string; accent: string; short: string }> = {
  0: { name: "None", accent: "slate", short: "0.0x" },
  1: { name: "Common", accent: "mint", short: "1.0x" },
  2: { name: "Uncommon", accent: "cyan", short: "2.0x" },
  3: { name: "Rare", accent: "violet", short: "3.0x" },
  4: { name: "Mythic", accent: "gold", short: "5.0x" },
};

const DISTRIBUTOR_DEPLOY_BLOCK = 10_755_237;
// v2 token emits RewardWithdrawn(address indexed user, address indexed to, uint256 amount)
const REWARD_WITHDRAWN_TOPIC = ethers.id("RewardWithdrawn(address,address,uint256)");

function formatUnits(value: bigint, decimals = 18, places = 4) {
  const formatted = ethers.formatUnits(value, decimals);
  const [whole, fraction = ""] = formatted.split(".");
  if (places === 0) return whole;
  const trimmed = fraction.slice(0, places).replace(/0+$/, "");
  return trimmed ? `${whole}.${trimmed}` : whole;
}

function shortAddress(address: string) {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function weightToMultiplier(weight: number) {
  return `${(weight / 100).toFixed(1)}x`;
}

function fallbackSlotImage(rarity: number) {
  if (rarity === 4) return "/landing/ref-mythic.png";
  if (rarity === 3) return "/landing/ref-rare.png";
  if (rarity === 2) return "/landing/ref-rare.png";
  return "/landing/ref-common.png";
}

function computeProtocolShare(userWeight: number, totalWeight: string) {
  const total = Number(totalWeight);
  if (!total || !userWeight) return "0.00%";
  return `${((userWeight / total) * 100).toFixed(2)}%`;
}

function providerId(provider: EthereumProvider, fallback: string) {
  if (provider.isPhantom) return "app.phantom";
  if (provider.isMetaMask) return "io.metamask";
  return fallback;
}

function providerName(provider: EthereumProvider, fallback = "Injected Wallet") {
  if (provider.isPhantom) return "Phantom";
  if (provider.isMetaMask) return "MetaMask";
  return fallback;
}

function collectLegacyProviders() {
  const eth = window.ethereum;
  if (!eth) return [];
  const providers = eth.providers?.length ? eth.providers : [eth];
  return providers.map((provider, index) => ({
    id: providerId(provider, `legacy-${index}`),
    name: providerName(provider),
    provider,
  }));
}

function dedupeWalletProviders(providers: WalletProvider[]) {
  const seen = new Set<string>();
  return providers.filter((item) => {
    const key = `${item.rdns ?? item.id}:${item.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function findMetaMask(providers: WalletProvider[]) {
  return providers.find((item) => {
    const rdns = item.rdns?.toLowerCase() ?? "";
    const name = item.name.toLowerCase();
    return rdns.includes("metamask") || name.includes("metamask") || (Boolean(item.provider.isMetaMask) && !item.provider.isPhantom);
  });
}

function decodeDataJson(uri: string) {
  if (uri.startsWith("data:application/json;base64,")) {
    return JSON.parse(atob(uri.replace("data:application/json;base64,", "")));
  }

  const utf8Prefixes = ["data:application/json;utf8,", "data:application/json,"];
  const prefix = utf8Prefixes.find((candidate) => uri.startsWith(candidate));
  if (prefix) {
    return JSON.parse(decodeURIComponent(uri.slice(prefix.length)));
  }

  return null;
}

async function readReceivedRewards(provider: ethers.BrowserProvider, user: string) {
  // v2: rewards are deposited and withdrawn directly on the token contract.
  try {
    const logs = await provider.getLogs({
      address: CONTRACTS.token,
      fromBlock: DISTRIBUTOR_DEPLOY_BLOCK,
      toBlock: "latest",
      topics: [REWARD_WITHDRAWN_TOPIC, ethers.zeroPadValue(user, 32)],
    });
    return logs.reduce((total, log) => total + BigInt(log.data), 0n);
  } catch {
    return 0n;
  }
}

async function readTokenMedia(registry: ethers.Contract, tokenId: bigint) {
  if (tokenId === 0n) return { imageUrl: "", animationUrl: "" };
  try {
    const uri = (await registry.tokenURI(tokenId)) as string;
    const metadata = decodeDataJson(uri);
    return {
      imageUrl: typeof metadata?.image === "string" ? metadata.image : "",
      animationUrl: typeof metadata?.animation_url === "string" ? metadata.animation_url : "",
    };
  } catch {
    return { imageUrl: "", animationUrl: "" };
  }
}

function App() {
  const [account, setAccount] = useState("");
  const [chainId, setChainId] = useState<bigint | null>(null);
  const [data, setData] = useState<DashboardData>(ZERO_DATA);
  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [, setNotice] = useState("");
  const [dashboardTab, setDashboardTab] = useState<DashboardTab>("overview");
  const [txState, setTxState] = useState("");
  const [walletProviders, setWalletProviders] = useState<WalletProvider[]>([]);
  const selectedProviderRef = useRef<EthereumProvider | null>(null);

  // Object detail modal + listing flow.
  const [modalSlot, setModalSlot] = useState<SlotView | null>(null);
  const [modalListing, setModalListing] = useState<{ seller: string; priceWei: bigint } | null>(null);
  const [modalListingLoaded, setModalListingLoaded] = useState(false);
  const [listForm, setListForm] = useState({ price: "" });
  const [listTxState, setListTxState] = useState<"idle" | "approving" | "listing" | "cancelling" | "updating">("idle");
  const [openseaTxState, setOpenseaTxState] = useState<"idle" | "approving" | "wrapping" | "listing">("idle");

  // Bulk-list modal state. One signature for the wrapBatch tx (chunked for >50 cores) and
  // one Seaport bulk signature for all listings — regardless of N. Per-rarity pricing.
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkPrices, setBulkPrices] = useState<Record<string, string>>({
    Common: "",
    Uncommon: "",
    Rare: "",
    Mythic: "",
  });
  const [bulkTxState, setBulkTxState] = useState<"idle" | "approving" | "wrapping" | "listing" | "done">("idle");
  const [bulkProgress, setBulkProgress] = useState({ wrapped: 0, listed: 0, total: 0 });
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  const connected = Boolean(account);
  const correctNetwork = chainId === MAINNET_CHAIN_ID;
  const disconnectedMode = !connected;
  const metamaskWallet = useMemo(() => findMetaMask(walletProviders), [walletProviders]);
  const protocolShare = useMemo(() => computeProtocolShare(data.userWeight, data.totalWeight), [data]);
  const dashboardLayoutClass =
    dashboardTab === "objects" ? "dashboard-layout objects-only" : dashboardTab === "rewards" ? "dashboard-layout rewards-only" : "dashboard-layout";
  const showObjects = dashboardTab === "overview" || dashboardTab === "objects";
  const showRewards = dashboardTab === "overview" || dashboardTab === "rewards";
  const dashboardTabs: Array<{ key: DashboardTab; label: string; count?: number }> = [
    { key: "overview", label: "Overview" },
    { key: "objects", label: "Objects", count: data.activeSlots },
    { key: "rewards", label: "Rewards" },
  ];

  const getProvider = useCallback(async (explicitProvider?: EthereumProvider) => {
    const injected = explicitProvider ?? selectedProviderRef.current ?? metamaskWallet?.provider ?? window.ethereum;
    if (!injected) throw new Error("No injected wallet found. Install or unlock MetaMask.");
    selectedProviderRef.current = injected;
    return new ethers.BrowserProvider(injected);
  }, [metamaskWallet]);

  const loadDashboard = useCallback(
    async (address = account) => {
      if (!address || !window.ethereum) return;
      setLoadState("loading");
      setData(ZERO_DATA);
      setNotice("Loading live wallet data from Ethereum...");
      try {
        const provider = await getProvider();
        const network = await provider.getNetwork();
        setChainId(network.chainId);

        if (network.chainId !== MAINNET_CHAIN_ID) {
          setData(ZERO_DATA);
          setLoadState("error");
          setNotice("Switch to Ethereum mainnet to read live UNICORE state.");
          return;
        }

        // v2: token contract owns ERC-20 + slots + rewards. wethBalance is now native ETH;
        // userWeight is the same as activeWeight; MAX_SUPPLY is INITIAL_SUPPLY (immutable).
        const token = new ethers.Contract(CONTRACTS.token, TOKEN_ABI, provider);
        // Kept as no-op stubs so anything below that still references them does not crash.
        const weth = token;
        const distributor = token;
        const registry = token;
        void weth; void distributor; void registry;

        const [
          tokenBalance,
          wethBalance,
          pendingRewards,
          receivedRewards,
          totalDeposited,
          totalWithdrawn,
          activeSlotsRaw,
          liveObjectsRaw,
          activeWeightRaw,
          userWeightRaw,
          totalWeightRaw,
          totalMintedRaw,
          totalSupplyRaw,
          maxSupplyRaw,
          unitRaw,
        ] = await Promise.all([
          token.balanceOf(address),
          provider.getBalance(address),
          token.pendingRewards(address),
          readReceivedRewards(provider, address),
          token.totalDepositedRewards(),
          token.totalWithdrawnRewards(),
          token.activeSlotCount(address),
          token.UnicoresTotalCount(),
          token.activeWeight(address),
          token.activeWeight(address),
          token.totalWeight(),
          token.totalMinted(),
          token.totalSupply(),
          token.INITIAL_SUPPLY(),
          token.UNIT_PER_UNICORE(),
        ]);

        const activeSlots = Number(activeSlotsRaw);
        const liveObjects = liveObjectsRaw as bigint;
        const totalSupply = totalSupplyRaw as bigint;
        const maxSupply = maxSupplyRaw as bigint;
        const unit = unitRaw as bigint;
        const totalWholeUnits = unit > 0n ? maxSupply / unit : 0n;
        const dustUnits = totalWholeUnits > liveObjects ? totalWholeUnits - liveObjects : 0n;
        const slotIndexes = Array.from({ length: Math.min(activeSlots, 24) }, (_, index) => index + 1);
        const slots = await Promise.all(
          slotIndexes.map(async (slotIndex): Promise<SlotView> => {
            const slot = await token.slotOf(address, slotIndex);
            const rarity = Number(slot.rarity);
            const weight = Number(slot.weight);
            const meta = rarityMeta[rarity] ?? rarityMeta[0];
            const tokenId = slot.tokenId as bigint;
            const active = Boolean(slot.active);
            const media = active ? await readTokenMedia(token, tokenId) : { imageUrl: "", animationUrl: "" };
            return {
              index: slotIndex,
              rarity,
              rarityName: meta.name,
              weight,
              multiplier: weightToMultiplier(weight),
              generation: Number(slot.generation),
              mintedAtBlock: String(slot.mintedAtBlock),
              tokenId: String(tokenId),
              seed: String(slot.seed),
              assetId: `UNICORE-${String(slot.assetId).padStart(5, "0")}`,
              active,
              imageUrl: media.imageUrl,
              animationUrl: media.animationUrl,
            };
          }),
        );

        setData({
          tokenBalance: formatUnits(tokenBalance, 18, 4),
          totalSupply: formatUnits(totalSupply, 18, 0),
          maxSupply: formatUnits(maxSupply, 18, 0),
          wethBalance: formatUnits(wethBalance, 18, 6),
          pendingRewards: formatUnits(pendingRewards, 18, 8),
          receivedRewards: formatUnits(receivedRewards, 18, 8),
          totalDeposited: formatUnits(totalDeposited, 18, 8),
          totalWithdrawn: formatUnits(totalWithdrawn, 18, 8),
          activeSlots,
          liveObjects: String(liveObjects),
          dustUnits: String(dustUnits),
          activeWeight: Number(activeWeightRaw),
          userWeight: Number(userWeightRaw),
          totalWeight: String(totalWeightRaw),
          totalMinted: String(totalMintedRaw),
          slots,
        });
        setLoadState("ready");
        setNotice("Live mainnet state loaded.");
      } catch (error) {
        setData(ZERO_DATA);
        setLoadState("error");
        setNotice(error instanceof Error ? error.message : "Unable to load dashboard state.");
      }
    },
    [account, getProvider],
  );

  const connectWallet = useCallback(async (requestedWallet?: WalletProvider) => {
    try {
      const wallet = requestedWallet ?? metamaskWallet;
      if (!wallet) {
        setNotice("MetaMask was not found. If it is installed, unlock it and refresh this page.");
        return;
      }
      setUserDisconnected(false);
      selectedProviderRef.current = wallet.provider;
      const provider = await getProvider(wallet.provider);
      const accounts = (await provider.send("eth_requestAccounts", [])) as string[];
      let network = await provider.getNetwork();
      setAccount(accounts[0] ?? "");
      setChainId(network.chainId);
      // Single-click UX: if MetaMask is on the wrong chain after connect, immediately
      // prompt the chain switch instead of forcing the user to click the wallet button
      // a second time. Two MetaMask popups happen back-to-back, but the user clicks once.
      if (network.chainId !== MAINNET_CHAIN_ID) {
        try {
          await wallet.provider.request({
            method: "wallet_switchEthereumChain",
            params: [{ chainId: MAINNET_CHAIN_HEX }],
          });
          network = await provider.getNetwork();
          setChainId(network.chainId);
        } catch {
          // user rejected the switch; the dashboard stays in wrong-network state and the
          // nav button will show the "Mainnet" prompt for them to click manually.
        }
      }
      setNotice(`Connected with ${wallet.name}. Loading live mainnet data...`);
      if (accounts[0]) await loadDashboard(accounts[0]);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Wallet connection failed.");
    }
  }, [getProvider, loadDashboard, metamaskWallet]);

  const switchToMainnet = useCallback(async () => {
    const wallet = selectedProviderRef.current ?? metamaskWallet?.provider ?? window.ethereum;
    if (!wallet) return;
    try {
      await wallet.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: MAINNET_CHAIN_HEX }],
      });
      await loadDashboard();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not switch network.");
    }
  }, [loadDashboard, metamaskWallet]);

  // Local-only disconnect: clears the dashboard's view of the wallet. MetaMask still
  // remembers the approval per-origin until the user revokes it in MetaMask itself.
  const disconnectWallet = useCallback(() => {
    setUserDisconnected(true);
    setAccount("");
    setChainId(null);
    setData(ZERO_DATA);
    setLoadState("idle");
    setNotice("");
    // Best-effort EIP-2255 revocation. If the wallet doesn't support it (older
    // MetaMask, other wallets), the localStorage flag still keeps both pages in sync.
    const provider = selectedProviderRef.current ?? metamaskWallet?.provider ?? window.ethereum;
    if (provider) {
      provider
        .request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] })
        .catch(() => {
          // ignore – not all wallets implement EIP-2255 yet
        });
    }
    selectedProviderRef.current = null;
  }, [metamaskWallet]);

  // Open the modal for a slot, pre-fetch its current marketplace listing state.
  const openSlotModal = useCallback(
    async (slot: SlotView) => {
      setModalSlot(slot);
      setListForm({ price: "" });
      setListError(null);
      setListTxState("idle");
      setModalListing(null);
      setModalListingLoaded(false);
      try {
        const provider = await getProvider();
        const market = new ethers.Contract(CONTRACTS.marketplace, MARKETPLACE_ABI, provider);
        const result = (await market.listingOf(slot.tokenId)) as [string, bigint];
        const seller = result[0];
        const priceWei = result[1];
        if (seller && seller !== ethers.ZeroAddress) {
          setModalListing({ seller, priceWei });
        }
      } catch {
        // Probably preview/disconnected mode; leave listing as null.
      } finally {
        setModalListingLoaded(true);
      }
    },
    [getProvider],
  );

  const closeSlotModal = useCallback(() => {
    setModalSlot(null);
    setModalListing(null);
    setListError(null);
    setListTxState("idle");
  }, []);

  // Close modal on Escape.
  useEffect(() => {
    if (!modalSlot) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeSlotModal();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [modalSlot, closeSlotModal]);

  // List the active slot at the entered price. Sets the marketplace as a global
  // operator first if the user hasn't done so before — that's a one-time per-wallet
  // approval that lets the marketplace transfer ANY slot the user owns when sold.
  const handleList = useCallback(async () => {
    if (!modalSlot || !account) return;
    setListError(null);
    let priceWei: bigint;
    try {
      priceWei = ethers.parseEther(listForm.price.trim());
      if (priceWei <= 0n) throw new Error("Price must be greater than 0");
    } catch (error) {
      setListError(error instanceof Error ? error.message : "Invalid price");
      return;
    }
    try {
      const provider = await getProvider();
      const signer = await provider.getSigner();
      const token = new ethers.Contract(CONTRACTS.token, TOKEN_ABI, signer);

      const isOperator = (await token.unicoreOperators(account, CONTRACTS.marketplace)) as boolean;
      if (!isOperator) {
        setListTxState("approving");
        const approveTx = await token.setUnicoreOperator(CONTRACTS.marketplace, true);
        await approveTx.wait();
      }

      setListTxState("listing");
      const market = new ethers.Contract(CONTRACTS.marketplace, MARKETPLACE_ABI, signer);
      const listTx = await market.list(modalSlot.tokenId, priceWei);
      await listTx.wait();

      setModalListing({ seller: account, priceWei });
      setListForm({ price: "" });
      setListTxState("idle");
      void loadDashboard();
    } catch (error) {
      setListError(error instanceof Error ? error.message : "List failed");
      setListTxState("idle");
    }
  }, [account, getProvider, listForm.price, loadDashboard, modalSlot]);

  // One-click "wrap → list" pipeline:
  //   1. Approve wrapper as operator on the token (one-time per wallet)
  //   2. wrap(tokenId) — pulls underlying core into the wrapper, mints the ERC-721
  //   3. Sign a Seaport listing via @opensea/sdk and post to OpenSea's API
  //
  // If VITE_OPENSEA_API_KEY isn't set OR the user left price empty, we fall back to
  // opening the asset on opensea.io so they can finish the listing manually.
  const handleListOnOpenSea = useCallback(async () => {
    if (!modalSlot || !account) return;
    setListError(null);

    const trimmed = listForm.price.trim();
    let priceEthString = "";
    if (trimmed.length > 0) {
      try {
        const priceWei = ethers.parseEther(trimmed);
        if (priceWei <= 0n) throw new Error("Price must be greater than 0");
        priceEthString = trimmed;
      } catch (error) {
        setListError(error instanceof Error ? error.message : "Invalid price");
        return;
      }
    }

    const apiKey = import.meta.env.VITE_OPENSEA_API_KEY as string | undefined;
    const wrapperAddress = CONTRACTS.wrappedUnicore.toLowerCase();
    const assetUrl = `https://opensea.io/assets/ethereum/${wrapperAddress}/${modalSlot.tokenId}`;

    try {
      const provider = await getProvider();
      const signer = await provider.getSigner();
      const token = new ethers.Contract(CONTRACTS.token, TOKEN_ABI, signer);

      const isOperator = (await token.unicoreOperators(account, CONTRACTS.wrappedUnicore)) as boolean;
      if (!isOperator) {
        setOpenseaTxState("approving");
        const approveTx = await token.setUnicoreOperator(CONTRACTS.wrappedUnicore, true);
        await approveTx.wait();
      }

      setOpenseaTxState("wrapping");
      const wrapper = new ethers.Contract(CONTRACTS.wrappedUnicore, WRAPPED_UNICORE_ABI, signer);
      const wrapTx = await wrapper.wrap(modalSlot.tokenId);
      await wrapTx.wait();
      void loadDashboard();

      // If we have a key + price, sign the Seaport listing programmatically — listing
      // goes live on OpenSea within seconds, no manual step. SDK is dynamically imported
      // so its ~150kb only ships to users who actually click this button.
      if (apiKey && priceEthString) {
        setOpenseaTxState("listing");
        const { OpenSeaSDK, Chain } = await import("@opensea/sdk");
        const sdk = new OpenSeaSDK(signer, { chain: Chain.Mainnet, apiKey });
        await sdk.createListing({
          asset: {
            tokenAddress: CONTRACTS.wrappedUnicore,
            tokenId: String(modalSlot.tokenId),
          },
          accountAddress: account,
          amount: priceEthString,
          expirationTime: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30, // 30 days
        });
      }

      setOpenseaTxState("idle");
      window.open(assetUrl, "_blank", "noopener,noreferrer");
    } catch (error) {
      // Wrap might have succeeded but listing failed — surface a recoverable message.
      setListError(
        error instanceof Error
          ? `${error.message}${apiKey ? " — your core may already be wrapped; try listing manually on OpenSea" : ""}`
          : "Listing failed",
      );
      setOpenseaTxState("idle");
    }
  }, [account, getProvider, listForm.price, loadDashboard, modalSlot]);

  // Bulk-list every unwrapped core the user owns. Single setUnicoreOperator + chunked
  // wrapBatch + bulk Seaport signature. For N cores, this is 2 tx + 1 signature regardless
  // of N (vs 2N + N for the per-core path).
  const handleBulkList = useCallback(async () => {
    if (!account || !data) return;
    const slots = data.slots;
    if (slots.length === 0) return;
    setBulkError(null);

    // Per-rarity validation: every rarity that has slots must have a price.
    const slotsByRarity: Record<string, SlotView[]> = {};
    for (const slot of slots) {
      (slotsByRarity[slot.rarityName] ??= []).push(slot);
    }
    for (const [rarity, list] of Object.entries(slotsByRarity)) {
      if (list.length === 0) continue;
      const raw = (bulkPrices[rarity] ?? "").trim();
      if (!raw) {
        setBulkError(`Enter a price for ${rarity} cores`);
        return;
      }
      try {
        const wei = ethers.parseEther(raw);
        if (wei <= 0n) throw new Error(`${rarity} price must be greater than 0`);
      } catch (error) {
        setBulkError(error instanceof Error ? error.message : `Invalid ${rarity} price`);
        return;
      }
    }

    const apiKey = import.meta.env.VITE_OPENSEA_API_KEY as string | undefined;
    if (!apiKey) {
      setBulkError("OpenSea API key not configured for this site. Bulk listing isn't available without it.");
      return;
    }

    setBulkProgress({ wrapped: 0, listed: 0, total: slots.length });

    try {
      const provider = await getProvider();
      const signer = await provider.getSigner();
      const token = new ethers.Contract(CONTRACTS.token, TOKEN_ABI, signer);

      // Step 1: operator approval (one-time per wallet, ever).
      const isOperator = (await token.unicoreOperators(account, CONTRACTS.wrappedUnicore)) as boolean;
      if (!isOperator) {
        setBulkTxState("approving");
        const approveTx = await token.setUnicoreOperator(CONTRACTS.wrappedUnicore, true);
        await approveTx.wait();
      }

      // Step 2: wrapBatch, chunked at 50 to stay well under any block-gas limit.
      setBulkTxState("wrapping");
      const wrapper = new ethers.Contract(CONTRACTS.wrappedUnicore, WRAPPED_UNICORE_ABI, signer);
      const tokenIds = slots.map((s) => BigInt(s.tokenId));
      const CHUNK = 50;
      let wrapped = 0;
      for (let i = 0; i < tokenIds.length; i += CHUNK) {
        const chunk = tokenIds.slice(i, i + CHUNK);
        const tx = await wrapper.wrapBatch(chunk);
        await tx.wait();
        wrapped += chunk.length;
        setBulkProgress((p) => ({ ...p, wrapped }));
      }

      // Step 3: Seaport bulk signature. SDK auto-prompts setApprovalForAll on the wrapper
      // for OpenSea's Conduit if not already set (one-time per wallet, ever).
      setBulkTxState("listing");
      const { OpenSeaSDK, Chain } = await import("@opensea/sdk");
      const sdk = new OpenSeaSDK(signer, { chain: Chain.Mainnet, apiKey });

      const expirationTime = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30; // 30 days
      const listings = slots.map((slot) => ({
        asset: {
          tokenAddress: CONTRACTS.wrappedUnicore,
          tokenId: slot.tokenId,
        },
        amount: bulkPrices[slot.rarityName].trim(),
        expirationTime,
      }));

      await sdk.createBulkListings({
        listings,
        accountAddress: account,
        continueOnError: true,
        onProgress: (completed: number, total: number) => {
          setBulkProgress((p) => ({ ...p, listed: completed, total }));
        },
      });

      setBulkTxState("done");
      void loadDashboard();
    } catch (error) {
      setBulkError(error instanceof Error ? error.message : "Bulk listing failed");
      setBulkTxState("idle");
    }
  }, [account, data, bulkPrices, getProvider, loadDashboard]);

  const handleCancelListing = useCallback(async () => {
    if (!modalSlot || !account) return;
    setListError(null);
    setListTxState("cancelling");
    try {
      const provider = await getProvider();
      const signer = await provider.getSigner();
      const market = new ethers.Contract(CONTRACTS.marketplace, MARKETPLACE_ABI, signer);
      const tx = await market.cancel(modalSlot.tokenId);
      await tx.wait();
      setModalListing(null);
      setListTxState("idle");
      void loadDashboard();
    } catch (error) {
      setListError(error instanceof Error ? error.message : "Cancel failed");
      setListTxState("idle");
    }
  }, [account, getProvider, loadDashboard, modalSlot]);

  const handleUpdatePrice = useCallback(async () => {
    if (!modalSlot || !account) return;
    setListError(null);
    let priceWei: bigint;
    try {
      priceWei = ethers.parseEther(listForm.price.trim());
      if (priceWei <= 0n) throw new Error("Price must be greater than 0");
    } catch (error) {
      setListError(error instanceof Error ? error.message : "Invalid price");
      return;
    }
    setListTxState("updating");
    try {
      const provider = await getProvider();
      const signer = await provider.getSigner();
      const market = new ethers.Contract(CONTRACTS.marketplace, MARKETPLACE_ABI, signer);
      const tx = await market.updatePrice(modalSlot.tokenId, priceWei);
      await tx.wait();
      setModalListing({ seller: account, priceWei });
      setListForm({ price: "" });
      setListTxState("idle");
      void loadDashboard();
    } catch (error) {
      setListError(error instanceof Error ? error.message : "Update failed");
      setListTxState("idle");
    }
  }, [account, getProvider, listForm.price, loadDashboard, modalSlot]);

  const runKeeperAction = useCallback(
    async (action: "normalizeAvailableRewardClaims" | "depositAvailableRewards" | "settleAndWithdrawFor") => {
      // v2 mapping (no controller anymore):
      //   normalizeAvailableRewardClaims / depositAvailableRewards → hook.normalize()
      //     (one permissionless call pushes hook tax into the token's reward distributor)
      //   settleAndWithdrawFor → token.withdrawRewards()
      //     (each user calls for themselves; the token settles before transferring)
      if (!account) return;
      setTxState(action);
      try {
        const provider = await getProvider();
        const signer = await provider.getSigner();
        let tx;
        if (action === "settleAndWithdrawFor") {
          const token = new ethers.Contract(CONTRACTS.token, TOKEN_ABI, signer);
          tx = await token.withdrawRewards();
        } else {
          const hook = new ethers.Contract(CONTRACTS.hook, HOOK_ABI, signer);
          tx = await hook.normalize();
        }
        setNotice(`Submitted ${action}. Waiting for confirmation...`);
        await tx.wait();
        setNotice(`${action} confirmed.`);
        await loadDashboard(account);
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Transaction failed.");
      } finally {
        setTxState("");
      }
    },
    [account, getProvider, loadDashboard],
  );

  useEffect(() => {
    const announced = new Map<string, WalletProvider>();
    const sync = () => {
      setWalletProviders(dedupeWalletProviders([...announced.values(), ...collectLegacyProviders()]));
    };
    const handleAnnounce = (event: WindowEventMap["eip6963:announceProvider"]) => {
      announced.set(event.detail.info.uuid, {
        id: event.detail.info.uuid,
        name: event.detail.info.name,
        rdns: event.detail.info.rdns,
        icon: event.detail.info.icon,
        provider: event.detail.provider,
      });
      sync();
    };

    window.addEventListener("eip6963:announceProvider", handleAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    sync();

    return () => window.removeEventListener("eip6963:announceProvider", handleAnnounce);
  }, []);

  useEffect(() => {
    if (selectedProviderRef.current || !metamaskWallet) return;
    selectedProviderRef.current = metamaskWallet.provider;
  }, [metamaskWallet]);

  useEffect(() => {
    if (!metamaskWallet) return;
    if (isUserDisconnected()) return; // user explicitly disconnected (persisted across pages)
    const wallet = metamaskWallet;
    let cancelled = false;
    async function hydrateConnectedWallet() {
      try {
        selectedProviderRef.current = wallet.provider;
        const provider = await getProvider(wallet.provider);
        const accounts = (await provider.send("eth_accounts", [])) as string[];
        const network = await provider.getNetwork();
        if (cancelled) return;
        setChainId(network.chainId);
        if (accounts[0]) {
          setAccount(accounts[0]);
          await loadDashboard(accounts[0]);
        }
      } catch {
        if (!cancelled) setNotice("Wallet is not connected yet.");
      }
    }
    void hydrateConnectedWallet();
    return () => {
      cancelled = true;
    };
  }, [getProvider, loadDashboard, metamaskWallet]);

  useEffect(() => {
    const wallet = selectedProviderRef.current ?? metamaskWallet?.provider;
    if (!wallet?.on) return;
    const handleAccounts = (accounts: unknown) => {
      const list = Array.isArray(accounts) ? (accounts as string[]) : [];
      // After explicit disconnect, ignore MetaMask re-broadcasting that an account is
      // still selected; user has to click Connect to opt back in.
      if (isUserDisconnected() && list[0]) return;
      setAccount(list[0] ?? "");
      if (list[0]) {
        void loadDashboard(list[0]);
      } else {
        setData(ZERO_DATA);
        setLoadState("idle");
        setNotice("");
      }
    };
    const handleChain = (id: unknown) => {
      if (typeof id === "string") setChainId(BigInt(id));
      if (account) void loadDashboard(account);
    };
    wallet.on("accountsChanged", handleAccounts);
    wallet.on("chainChanged", handleChain);
    return () => {
      wallet.removeListener?.("accountsChanged", handleAccounts);
      wallet.removeListener?.("chainChanged", handleChain);
    };
  }, [account, loadDashboard, metamaskWallet]);

  return (
    <main className="app-shell dashboard-world">
      <div className="dashboard-ticker" aria-label="Dashboard ticker">
        <div>
          <span>UNICORE NOW LIVE</span>
          <span>REWARD COMMAND</span>
          <span>V4 HOOKS ONLINE</span>
          <span>MYTHIC SLOTS ACTIVE</span>
          <span>UNICORE NOW LIVE</span>
          <span>REWARD COMMAND</span>
        </div>
      </div>

      <header className="topbar" aria-label="UNICORE navigation">
        <div className="topbar-shell">
          <a className="brand-mark" href="/" aria-label="UNICORE home">
            <img className="dashboard-brand-logo" src="/landing/logo-cutout.png" alt="" aria-hidden="true" />
            <span>UNICORE</span>
          </a>
          <nav className="topbar-links" aria-label="Sections">
            <a href="/">Home</a>
            <a className="is-active" href="/dashboard" aria-current="page">
              Dashboard
            </a>
            <a href="/swap">Swap</a>
            <a href="/market">Market</a>
            <a href="/stats">Stats</a>
            <a href="/docs">Docs</a>
          </nav>
          <div className="topbar-actions">
            <WalletNavButton
              variant="dashboard"
              account={account}
              correctNetwork={correctNetwork}
              onConnect={() => connectWallet(metamaskWallet)}
              onDisconnect={disconnectWallet}
              onSwitchChain={switchToMainnet}
            />
          </div>
        </div>
      </header>

      <section className="dashboard-hero" id="overview" aria-label="Dashboard overview">
        <div className="dashboard-hero-cover">
          <img src="/landing/dashboard-banner.png" alt="" aria-hidden="true" />
        </div>

        <div className="dashboard-hero-inner">
          <div className="dashboard-hero-main">
            <div className="dashboard-hero-copy">
              <div className="dashboard-hero-identity">
                <div className="dashboard-hero-meta">
                  <h1>Dashboard</h1>
                  <p>
                    <span>Wallet</span>
                    <span>{connected ? shortAddress(account) : "Wallet not connected"}</span>
                    <span>{data.activeSlots.toLocaleString()} slots</span>
                    <a href={`https://etherscan.io/address/${CONTRACTS.token}`} target="_blank" rel="noreferrer">
                      Token contract <ExternalLink size={11} strokeWidth={2.3} />
                    </a>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="dashboard-shell" aria-label="UNICORE account metrics">
        <div className="dashboard-stat-strip">
          <Metric icon={<Coins />} label="UNICORE balance" value={data.tokenBalance} note={disconnectedMode ? "Wallet state" : `${data.activeSlots} whole-token slots`} />
          <Metric icon={<Gem />} label="Reward power" value={data.activeWeight.toLocaleString()} note={disconnectedMode ? "Multiplier weight" : `${protocolShare} of active weight`} />
          <Metric icon={<Droplets />} label="WETH received" value={data.receivedRewards} note={`${data.pendingRewards} pending now`} />
          <Metric icon={<Layers3 />} label="Live objects" value={data.liveObjects} note={`${data.dustUnits} dust units · ${data.totalMinted} historical mints`} />
        </div>

        <div className="dashboard-browse-head">
          <div className="dashboard-tabs" role="tablist" aria-label="Dashboard views">
            {dashboardTabs.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={dashboardTab === item.key}
                className={dashboardTab === item.key ? "is-active" : ""}
                onClick={() => setDashboardTab(item.key)}
              >
                {item.label}
                {typeof item.count === "number" ? <span>{item.count}</span> : null}
              </button>
            ))}
          </div>

        </div>

        <div className={dashboardLayoutClass}>
          {showObjects ? (
            <div className="panel slots-panel">
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">On-Chain Object slots</span>
                  <h2>{disconnectedMode ? "Reward cores" : "Active On-Chain Objects"}</h2>
                </div>
                <div className="panel-heading-actions">
                  {!disconnectedMode && data.slots.length > 0 ? (
                    <button
                      type="button"
                      className="dashboard-bulk-list-btn"
                      onClick={() => {
                        setBulkError(null);
                        setBulkTxState("idle");
                        setBulkProgress({ wrapped: 0, listed: 0, total: data.slots.length });
                        setBulkOpen(true);
                      }}
                      title="Wrap and list every core in this wallet on OpenSea in one shot"
                    >
                      <ExternalLink size={13} strokeWidth={2.2} />
                      List all on OpenSea
                    </button>
                  ) : null}
                  <span className="count-pill">{disconnectedMode ? `${data.activeSlots} slots` : `${data.activeSlots} active`}</span>
                </div>
              </div>

              <div className="slot-grid">
                {data.slots.length ? (
                  data.slots.map((slot) => <SlotCard key={slot.tokenId} slot={slot} onSelect={openSlotModal} />)
                ) : (
                  <div className="empty-state">
                    <Gem size={24} />
                    <strong>No active slots yet</strong>
                    <span>Buy at least 1 full UNICORE to mint the first multiplier On-Chain Object.</span>
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {showRewards ? (
            <aside className="side-stack">
              <div className="panel reward-panel">
                <div className="panel-heading compact">
                  <div>
                    <span className="eyebrow">Rewards</span>
                    <h2>WETH distribution</h2>
                  </div>
                  <BadgeCheck size={22} />
                </div>
                <div className="reward-balance">
                  <span>Pending</span>
                  <strong>{data.pendingRewards}</strong>
                  <small>WETH</small>
                </div>
                <div className="split-row">
                  <span>Total deposited</span>
                  <strong>{data.totalDeposited}</strong>
                </div>
                <div className="split-row">
                  <span>Received by wallet</span>
                  <strong>{data.receivedRewards}</strong>
                </div>
                <div className="split-row">
                  <span>WETH wallet balance</span>
                  <strong>{data.wethBalance}</strong>
                </div>
                <button
                  type="button"
                  className="reward-claim-button"
                  onClick={() => runKeeperAction("settleAndWithdrawFor")}
                  disabled={!connected || !correctNetwork || txState === "settleAndWithdrawFor"}
                >
                  {txState === "settleAndWithdrawFor" ? "Claiming..." : "Claim rewards"}
                </button>
              </div>

              <div className="panel protocol-panel">
                <div className="panel-heading compact">
                  <div>
                    <span className="eyebrow">Protocol</span>
                    <h2>Wallet state</h2>
                  </div>
                  <Gauge size={22} />
                </div>
                <div className="split-row">
                  <span>Total supply</span>
                  <strong>{data.totalSupply}</strong>
                </div>
                <div className="split-row">
                  <span>Max supply</span>
                  <strong>{data.maxSupply}</strong>
                </div>
                <div className="split-row">
                  <span>Protocol share</span>
                  <strong>{protocolShare}</strong>
                </div>
                <div className="split-row">
                  <span>Network</span>
                  <strong>{connected ? (correctNetwork ? "Ethereum" : "Wrong network") : "Wallet not connected"}</strong>
                </div>
              </div>
            </aside>
          ) : null}
        </div>
      </section>

      {modalSlot ? (
        <div className="object-modal-overlay" role="dialog" aria-modal="true" onClick={closeSlotModal}>
          <div className="object-modal" onClick={(event) => event.stopPropagation()}>
            <button type="button" className="object-modal-close" onClick={closeSlotModal} aria-label="Close">
              <X size={18} strokeWidth={2.2} />
            </button>
            <div className="object-modal-art">
              {modalSlot.animationUrl ? (
                <iframe
                  className="slot-nft-animation"
                  src={modalSlot.animationUrl}
                  title={`UNICORE ${modalSlot.rarityName} #${modalSlot.tokenId}`}
                  loading="lazy"
                />
              ) : (
                <img
                  className="slot-nft-image live-nft-image"
                  src={modalSlot.imageUrl || fallbackSlotImage(modalSlot.rarity)}
                  alt={`UNICORE ${modalSlot.rarityName} #${modalSlot.tokenId}`}
                />
              )}
            </div>
            <div className="object-modal-body">
              <header className="object-modal-head">
                <div>
                  <span className="eyebrow">Object</span>
                  <h2>UNICORE {modalSlot.rarityName} #{modalSlot.tokenId}</h2>
                </div>
              </header>
              <dl className="object-modal-meta">
                <div><dt>Token ID</dt><dd>#{modalSlot.tokenId}</dd></div>
                <div><dt>Rarity</dt><dd>{modalSlot.rarityName}</dd></div>
                <div><dt>Weight</dt><dd className="object-modal-mult">{modalSlot.multiplier}</dd></div>
                <div><dt>Generation</dt><dd>{modalSlot.generation}</dd></div>
                <div><dt>Asset</dt><dd>{modalSlot.assetId}</dd></div>
                <div><dt>Minted at</dt><dd>block {modalSlot.mintedAtBlock}</dd></div>
              </dl>

              <div className="object-modal-listing">
                {!modalListingLoaded ? (
                  <p className="object-modal-status">Loading marketplace state…</p>
                ) : modalListing ? (
                  modalListing.seller.toLowerCase() === account.toLowerCase() ? (
                    <>
                      <p className="object-modal-status">
                        Listed at <strong>{ethers.formatEther(modalListing.priceWei)} ETH</strong>
                      </p>
                      <div className="object-modal-form">
                        <input
                          type="number"
                          step="0.0001"
                          min="0"
                          placeholder="New price (ETH)"
                          value={listForm.price}
                          onChange={(event) => setListForm({ price: event.target.value })}
                        />
                        <button
                          type="button"
                          className="object-modal-primary"
                          disabled={listTxState !== "idle"}
                          onClick={handleUpdatePrice}
                        >
                          {listTxState === "updating" ? "Updating…" : "Update price"}
                        </button>
                        <button
                          type="button"
                          className="object-modal-secondary"
                          disabled={listTxState !== "idle"}
                          onClick={handleCancelListing}
                        >
                          {listTxState === "cancelling" ? "Cancelling…" : "Cancel listing"}
                        </button>
                      </div>
                    </>
                  ) : (
                    <p className="object-modal-status">
                      Listed by another wallet ({shortAddress(modalListing.seller)}) at{" "}
                      <strong>{ethers.formatEther(modalListing.priceWei)} ETH</strong>
                    </p>
                  )
                ) : (
                  <>
                    <p className="object-modal-status">Not listed</p>
                    <div className="object-modal-form object-modal-form-stacked">
                      <label className="object-modal-field-label" htmlFor="object-modal-price">
                        Listing price
                      </label>
                      <input
                        id="object-modal-price"
                        type="number"
                        step="0.0001"
                        min="0"
                        placeholder="Price (ETH) — used by both options below"
                        value={listForm.price}
                        onChange={(event) => setListForm({ price: event.target.value })}
                      />
                      <div className="object-modal-form-buttons">
                        <button
                          type="button"
                          className="object-modal-primary"
                          disabled={listTxState !== "idle" || openseaTxState !== "idle" || !account}
                          onClick={handleList}
                        >
                          <Tag size={14} strokeWidth={2.2} />
                          {listTxState === "approving"
                            ? "Approving…"
                            : listTxState === "listing"
                              ? "Listing…"
                              : "List on Unicore"}
                        </button>
                        <button
                          type="button"
                          className="object-modal-opensea"
                          disabled={listTxState !== "idle" || openseaTxState !== "idle" || !account}
                          onClick={handleListOnOpenSea}
                        >
                          <ExternalLink size={14} strokeWidth={2.2} />
                          {openseaTxState === "approving"
                            ? "Approving…"
                            : openseaTxState === "wrapping"
                              ? "Wrapping…"
                              : openseaTxState === "listing"
                                ? "Listing…"
                                : "List on OpenSea"}
                        </button>
                      </div>
                    </div>
                    <p className="object-modal-hint">
                      <strong>Unicore</strong> · native marketplace · 3% fee · stays as a core · earnings keep flowing.
                      <br />
                      <strong>OpenSea</strong> · wraps into ERC-721 · 3% royalty · earnings still flow while wrapped,
                      settled to you on sale.
                    </p>
                  </>
                )}
                {listError ? <p className="object-modal-error">{listError}</p> : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {bulkOpen && data ? (
        <div
          className="object-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (bulkTxState === "idle" || bulkTxState === "done") setBulkOpen(false);
          }}
        >
          <div className="bulk-modal" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="object-modal-close"
              onClick={() => setBulkOpen(false)}
              disabled={bulkTxState !== "idle" && bulkTxState !== "done"}
              aria-label="Close"
            >
              <X size={18} strokeWidth={2.2} />
            </button>
            <div className="bulk-modal-body">
              <header className="bulk-modal-head">
                <span className="eyebrow">OpenSea</span>
                <h2>List all on OpenSea</h2>
                <p>
                  Wraps every core in your wallet into an ERC-721 and signs a Seaport bulk listing at the prices
                  you set. <strong>Two transactions, one signature</strong>, no matter how many cores.
                </p>
              </header>

              {(() => {
                const slotsByRarity: Record<string, SlotView[]> = {};
                for (const slot of data.slots) {
                  (slotsByRarity[slot.rarityName] ??= []).push(slot);
                }
                const rarityOrder = ["Mythic", "Rare", "Uncommon", "Common"];

                if (bulkTxState === "wrapping" || bulkTxState === "listing" || bulkTxState === "approving") {
                  return (
                    <div className="bulk-modal-progress">
                      <div className="bulk-progress-row">
                        <span>Wrapping</span>
                        <strong>
                          {bulkProgress.wrapped} / {bulkProgress.total}
                        </strong>
                      </div>
                      <div className="bulk-progress-bar">
                        <div
                          className="bulk-progress-fill"
                          style={{ width: `${(bulkProgress.wrapped / Math.max(1, bulkProgress.total)) * 100}%` }}
                        />
                      </div>
                      <div className="bulk-progress-row">
                        <span>Listing</span>
                        <strong>
                          {bulkProgress.listed} / {bulkProgress.total}
                        </strong>
                      </div>
                      <div className="bulk-progress-bar">
                        <div
                          className="bulk-progress-fill"
                          style={{ width: `${(bulkProgress.listed / Math.max(1, bulkProgress.total)) * 100}%` }}
                        />
                      </div>
                      <p className="bulk-progress-status">
                        {bulkTxState === "approving"
                          ? "Confirming wrapper approval…"
                          : bulkTxState === "wrapping"
                            ? "Confirm the wrapBatch tx in your wallet…"
                            : "Sign the Seaport bulk listing in your wallet…"}
                      </p>
                    </div>
                  );
                }

                if (bulkTxState === "done") {
                  return (
                    <div className="bulk-modal-done">
                      <strong>✓ Listed {bulkProgress.listed} cores on OpenSea.</strong>
                      <p>
                        They're live now and OpenSea is indexing — the collection page should populate within
                        a few minutes.
                      </p>
                      <div className="bulk-modal-actions">
                        <a
                          className="object-modal-opensea"
                          href={`https://opensea.io/assets/ethereum/${CONTRACTS.wrappedUnicore.toLowerCase()}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <ExternalLink size={14} strokeWidth={2.2} />
                          View collection
                        </a>
                        <button
                          type="button"
                          className="object-modal-secondary"
                          onClick={() => setBulkOpen(false)}
                        >
                          Done
                        </button>
                      </div>
                    </div>
                  );
                }

                // Idle: per-rarity price inputs.
                return (
                  <>
                    <p className="bulk-modal-summary">
                      You have <strong>{data.slots.length}</strong> unwrapped core
                      {data.slots.length === 1 ? "" : "s"} ready to list.
                    </p>
                    <div className="bulk-modal-rarity-grid">
                      {rarityOrder.map((rarity) => {
                        const list = slotsByRarity[rarity] ?? [];
                        if (list.length === 0) return null;
                        return (
                          <label key={rarity} className={`bulk-rarity-row rarity-${rarity.toLowerCase()}`}>
                            <span className="bulk-rarity-name">
                              {rarity}
                              <small> · {list.length} core{list.length === 1 ? "" : "s"}</small>
                            </span>
                            <div className="bulk-rarity-input">
                              <input
                                type="number"
                                step="0.0001"
                                min="0"
                                placeholder="0.00"
                                value={bulkPrices[rarity] ?? ""}
                                onChange={(event) =>
                                  setBulkPrices((prev) => ({ ...prev, [rarity]: event.target.value }))
                                }
                              />
                              <span>ETH</span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                    {bulkError ? <p className="object-modal-error">{bulkError}</p> : null}
                    <div className="bulk-modal-footnote">
                      Flow: <em>operator approval</em> (one-time) → <em>wrapBatch</em> tx (chunked at 50 if you have
                      more) → <em>Seaport bulk signature</em>. Earnings keep flowing while wrapped.
                    </div>
                    <div className="bulk-modal-actions">
                      <button
                        type="button"
                        className="object-modal-secondary"
                        onClick={() => setBulkOpen(false)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="object-modal-opensea"
                        onClick={handleBulkList}
                        disabled={!account || data.slots.length === 0}
                      >
                        <ExternalLink size={14} strokeWidth={2.2} />
                        List {data.slots.length} core{data.slots.length === 1 ? "" : "s"}
                      </button>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function Metric({ icon, label, value, note }: { icon: React.ReactNode; label: string; value: string; note: string }) {
  return (
    <article className="metric-card">
      <div className="metric-icon">{icon}</div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{note}</small>
      </div>
    </article>
  );
}

function SlotCard({ slot, onSelect }: { slot: SlotView; onSelect?: (slot: SlotView) => void }) {
  const meta = rarityMeta[slot.rarity] ?? rarityMeta[0];
  const bars = Math.max(1, Math.min(5, Math.round(slot.weight / 100)));
  const imageSrc = slot.imageUrl || fallbackSlotImage(slot.rarity);
  const animationSrc = slot.animationUrl;
  const clickable = Boolean(onSelect);

  return (
    <article
      className={`slot-card ${meta.accent}${clickable ? " is-clickable" : ""}`}
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? () => onSelect?.(slot) : undefined}
      onKeyDown={
        clickable
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect?.(slot);
              }
            }
          : undefined
      }
    >
      <div className="slot-topline">
        <span>#{slot.tokenId}</span>
        <strong>{slot.multiplier}</strong>
      </div>
      <div className={`slot-core with-image rarity-${slot.rarity}`}>
        {animationSrc ? (
          <iframe
            className="slot-nft-animation"
            src={animationSrc}
            title={`UNICORE ${slot.rarityName} #${slot.tokenId} animation`}
            loading="lazy"
          />
        ) : (
          <img className="slot-nft-image live-nft-image" src={imageSrc} alt={`UNICORE ${slot.rarityName} #${slot.tokenId}`} />
        )}
      </div>
      <div className="slot-meta">
        <strong>{slot.rarityName}</strong>
        <span>{slot.assetId} · Gen {slot.generation}</span>
      </div>
      <div className="bar-meter" aria-label={`${slot.multiplier} multiplier meter`}>
        {Array.from({ length: 5 }, (_, index) => (
          <span key={index} className={index < bars ? "on" : ""} />
        ))}
      </div>
    </article>
  );
}

export default App;
