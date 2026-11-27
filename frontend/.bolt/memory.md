# Project memory

## Product intent & audience

- Solana-based dApp with a multi-role escrow/marketplace flow: Buyer, Seller, Arbiter
- Users can create offers (initiated from the Buyer role)
- Targets devnet for development/demo; production-grade UI expected

## Brand personality & voice

- Helpful, practical, developer-leaning; explains blockchain prerequisites clearly
- No fluff; direct guidance on funding wallets and network setup

## Visual design & UX direction

- Role-selection interface as the default landing entry point (Buyer / Seller / Arbiter)
- Tabbed navigation by role; "Create an offer" lives in the Buyer tab
- Preview-pane-first: app is viewed in Bolt's preview panel
- Requires wallet extension interaction (Phantom/Solflare); preview may need focus click

## Decisions, constraints & rationale

- Solana devnet is the active network for demos
- Demo wallets are available by default but hold zero SOL — real transactions fail until funded via a devnet faucet
- Users can alternatively connect a real Phantom/Solflare wallet set to Devnet
- Tech stack: Vite + React, JSX, Tailwind CSS, React hooks, Lucide React icons
- Module imports use `@/` alias mapped to `src/`
- No extra UI/icon packages beyond defaults unless explicitly requested

## Open questions & assumptions

- Full scope of Seller and Arbiter role functionality not yet observed
- Assumed escrow/dispute-resolution model inferred from the Arbiter role naming
- On-chain program details (escrow smart contract, transaction flow) not yet documented