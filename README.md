# ADERA-pay

Non-custodial USDC escrow protocol on Solana built for peer-to-peer social commerce (Telegram, WhatsApp, Instagram) in Addis Ababa, featuring one-time SHA-256 Delivery QR release.

- **Live Demo:** https://solana-escrow-web-ap-h83j.bolt.host
- **Network:** Solana Devnet
- **Program ID:** `8GzEXXpQXoZz1WnhqNkkWN9y8yTSifCcrfgmfSPUvwHD`

---

## How It Works

1. **Lock Funds & Generate QR (`make_offer`):** Buyer locks USDC into an isolated Vault PDA with immutable terms (amount, item hash, deadlines, arbiter) and generates a scannable Delivery QR ticket (`code_hash = sha256(order_pda || secret)`).
2. **Pin Order Terms (`accept_order`):** Seller verifies and pins the expected amount, delivery window, item hash, and arbiter on-chain to prevent front-running.
3. **Doorstep QR Settlement (`release_with_code`):** Delivery rider scans the buyer's QR code at drop-off; the Anchor program verifies the SHA-256 hash, transfers USDC to the seller, closes both PDA accounts, and refunds rent lamports to the buyer.
4. **Zero-Deadlock Guarantees:** Includes buyer timeout reclaim, mutual/arbiter dispute resolution, and a 7-day stale dispute 50/50 split (`split_stale_dispute`).

---

## Repository Structure

```text
ADERA-pay/
├── program/                 # Anchor smart contract & TypeScript tests
│   └── programs/rules/src/
│       ├── lib.rs           # On-chain instructions, PDA vaults & SPL token settlement
│       └── rules.rs         # Pure-Rust deterministic state machine & unit tests
└── frontend/                # React + TypeScript + Tailwind CSS web app
    └── src/
        ├── components/      # Buyer, Seller, Rider QR & Arbiter views
        └── lib/             # Solana Web3 instructions, QR ticket generator & wallet adapters
```

---

## Quick Start

### Frontend
```bash
cd frontend
npm install
npm run dev
```

### Smart Contract
```bash
cd program
anchor test
```
