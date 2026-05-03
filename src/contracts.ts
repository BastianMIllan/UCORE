// Target chain — Ethereum mainnet.
export const MAINNET_CHAIN_ID = 1n;
export const MAINNET_CHAIN_HEX = "0x1";

// ----------------------------------------------------------------------
// Contract addresses. Placeholder zero addresses until the mainnet deploy
// completes. After running:
//   forge script script/DeployUnicoreSystem.s.sol:DeployUnicoreSystem \
//     --rpc-url $RPC_URL --broadcast -vv
// drop the three logged addresses (UnicoreToken, UnicoreHook,
// UnicoreMarketplace) into `token` / `hook` / `marketplace` below and the
// dashboard / market will flip from preview mode to live data.
//
// `controller`, `distributor`, `slotRegistry`, `weth`, `universalRouter` are
// kept as zero-address aliases so any code still importing them from older
// builds compiles. They map onto the unified token where applicable.
// ----------------------------------------------------------------------
export const CONTRACTS = {
  // Mainnet deployment, broadcast 2026-05-02. Owner / fee wallet / lpWallet are all
  // 0x7Efe2F945f25AF47a00675e3e387DB335bCbB3a7. Pool not yet initialized at the time of write.
  token: "0xd4e43C86334940A246Daae8908c9b3cfb97c6817",
  hook: "0x80a26a3650d03b6332f0d88450D5c396a2C880Cc",
  marketplace: "0xfaaffC9D8316fEB2F55709fEA564161506dc1ee2",

  // DEPRECATED. v2 architecture folded these into the token. Keep as zero so
  // legacy reads short-circuit instead of hitting a wrong-shape contract.
  controller: "0x0000000000000000000000000000000000000000",
  distributor: "0x0000000000000000000000000000000000000000",
  slotRegistry: "0x0000000000000000000000000000000000000000",
  weth: "0x0000000000000000000000000000000000000000",
  universalRouter: "0x0000000000000000000000000000000000000000",
};

// ----------------------------------------------------------------------
// UnicoreToken: ERC-20 + on-chain object registry + reward distributor in
// one contract. All previously-separate controller/distributor/registry
// reads happen here.
// ----------------------------------------------------------------------
export const TOKEN_ABI = [
  // ERC-20 surface
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function allowance(address,address) view returns (uint256)",
  "function transfer(address,uint256) returns (bool)",
  "function transferFrom(address,address,uint256) returns (bool)",

  // Constants / wiring
  "function INITIAL_SUPPLY() view returns (uint256)",
  "function UNIT_PER_UNICORE() view returns (uint256)",
  "function MAX_SUPPLY() view returns (uint256)",
  "function poolManager() view returns (address)",
  "function lpWallet() view returns (address)",
  "function hook() view returns (address)",
  "function owner() view returns (address)",
  "function pendingOwner() view returns (address)",

  // Object registry views
  "function activeSlotCount(address) view returns (uint256)",
  "function activeWeight(address) view returns (uint256)",
  "function totalWeight() view returns (uint256)",
  "function totalMinted() view returns (uint256)",
  "function activeObjectCount() view returns (uint256)",
  "function UnicoresTotalCount() view returns (uint256)",
  "function OwnerUnicoresCount(address) view returns (uint256)",
  "function OwnerUnicore(address,uint256) view returns (uint256 id, uint256 seed)",
  "function OwnerUnicoresPage(address,uint256,uint256) view returns (tuple(uint256 id, uint256 seed, uint256 assetId, uint8 rarity, uint16 weight)[])",
  "function OwnerOwns(address,uint256) view returns (bool)",
  "function OwnerUnicoreIndex(address,uint256) view returns (uint256)",
  "function ownerOf(uint256) view returns (address)",
  "function tokenURI(uint256) view returns (string)",
  "function slotOf(address,uint256) view returns (tuple(uint8 rarity,uint16 weight,uint32 generation,uint64 mintedAtBlock,uint256 tokenId,uint256 seed,uint256 assetId,bool active))",
  "function tokenRecord(uint256) view returns (address user,uint256 slotIndex,uint8 rarity,uint16 weight,uint32 generation,uint64 mintedAtBlock,uint256 seed,uint256 assetId,bool active)",

  // Rewards (native ETH)
  "function pendingRewards(address) view returns (uint256)",
  "function totalDepositedRewards() view returns (uint256)",
  "function totalWithdrawnRewards() view returns (uint256)",
  "function rewardCredit(address) view returns (uint256)",
  "function rewardDebt(address) view returns (uint256)",
  "function withdrawRewards() returns (uint256)",
  "function withdrawRewardsTo(address) returns (uint256)",

  // Object-aware transfers + approvals
  "function transferUnicore(address,uint256) returns (bool)",
  "function transferUnicoresList(address,uint256[]) returns (bool)",
  "function transferUnicoreFrom(address,address,uint256) returns (bool)",
  "function approveUnicore(address,uint256)",
  "function setUnicoreOperator(address,bool)",
  "function unicoreApprovals(uint256) view returns (address)",
  "function unicoreOperators(address,address) view returns (bool)",

  // Events the UI watches
  "event Transfer(address indexed from, address indexed to, uint256 amount)",
  "event SlotMinted(address indexed user, uint256 indexed slotIndex, uint256 indexed tokenId, uint32 generation, uint8 rarity, uint16 weight)",
  "event SlotClosed(address indexed user, uint256 indexed slotIndex, uint32 generation)",
  "event SlotMoved(address indexed from, address indexed to, uint256 indexed tokenId)",
  "event RewardsDeposited(uint256 amount, uint256 distributed, uint256 carried)",
  "event RewardWithdrawn(address indexed user, address indexed to, uint256 amount)",
  "event RewardCredited(address indexed user, uint256 amount)",
  "event UnicoreApproval(address indexed owner_, address indexed approved, uint256 indexed tokenId)",
  "event UnicoreOperatorSet(address indexed owner_, address indexed operator, bool approved)",
];

// ----------------------------------------------------------------------
// UnicoreHook: v4 hook. Flat 3% tax. normalize() pushes accumulated tax
// from ERC-6909 claims and physical ETH balance into the token's reward
// distributor. Anyone can call normalize() — no privileged keeper.
// ----------------------------------------------------------------------
export const HOOK_ABI = [
  "function token() view returns (address)",
  "function poolManager() view returns (address)",
  "function owner() view returns (address)",
  "function pendingOwner() view returns (address)",
  "function TAX_BIPS() view returns (uint24)",
  "function currentTaxBips() view returns (uint24)",
  "function swapEntropy() view returns (bytes32)",
  "function randomSeed(bytes32) view returns (bytes32)",
  "function normalize() returns (uint256)",

  "event RewardsPushedToToken(uint256 amount)",
  "event SwapEntropyAdvanced(bytes32 newEntropy)",
];

// ----------------------------------------------------------------------
// UnicoreMarketplace: peer-to-peer fixed-price listings, 3% protocol fee,
// slippage-protected buy(tokenId, maxPrice), on-chain pagination.
// ----------------------------------------------------------------------
export const MARKETPLACE_ABI = [
  "function token() view returns (address)",
  "function feeAddress() view returns (address)",
  "function feeBips() view returns (uint96)",
  "function FEE_DENOMINATOR() view returns (uint96)",
  "function MAX_FEE_BIPS() view returns (uint96)",
  "function listings(uint256) view returns (address seller, uint96 priceWei)",
  "function listingOf(uint256) view returns (address seller, uint96 priceWei)",
  "function isListed(uint256) view returns (bool)",
  "function activeListingsCount() view returns (uint256)",
  "function activeListingAt(uint256) view returns (uint256)",
  "function getActiveListings(uint256,uint256) view returns (uint256[] tokenIds, address[] sellers, uint96[] prices)",
  "function list(uint256,uint96)",
  "function updatePrice(uint256,uint96)",
  "function cancel(uint256)",
  "function buy(uint256,uint96) payable",

  "event Listed(uint256 indexed tokenId, address indexed seller, uint96 priceWei)",
  "event PriceUpdated(uint256 indexed tokenId, address indexed seller, uint96 priceWei)",
  "event Cancelled(uint256 indexed tokenId, address indexed seller)",
  "event Sold(uint256 indexed tokenId, address indexed seller, address indexed buyer, uint96 priceWei, uint96 feeWei)",
];

// ----------------------------------------------------------------------
// Bare ERC-20 ABI (used for any external tokens; the token itself is fully
// covered by TOKEN_ABI above).
// ----------------------------------------------------------------------
export const ERC20_ABI = [
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
];

// ----------------------------------------------------------------------
// Deprecated v1 ABI exports. Older imports keep resolving; calls against
// CONTRACTS.controller / .distributor / .slotRegistry will hit zero address
// and the wrappers in Dashboard.tsx now route them through the token.
// ----------------------------------------------------------------------
export const CONTROLLER_ABI: string[] = TOKEN_ABI;
export const DISTRIBUTOR_ABI: string[] = TOKEN_ABI;
export const SLOT_REGISTRY_ABI: string[] = TOKEN_ABI;
