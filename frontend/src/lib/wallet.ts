import { PublicKey, Transaction, VersionedTransaction } from '@solana/web3.js';
import { useEffect, useState } from 'react';

export interface WalletSigner {
  publicKey: PublicKey;
  signTransaction: <T extends Transaction | VersionedTransaction>(tx: T) => Promise<T>;
}

interface SolanaProvider extends WalletSigner {
  isPhantom?: boolean;
  isConnected?: boolean;
  connect: () => Promise<{ publicKey: PublicKey }>;
  disconnect: () => Promise<void>;
}

declare global {
  interface Window {
    phantom?: { solana?: SolanaProvider };
    solflare?: SolanaProvider;
    solana?: SolanaProvider;
  }
}

export type WalletKind = 'phantom' | 'solflare' | 'demo';

export function getProvider(kind: WalletKind): SolanaProvider | null {
  if (kind === 'phantom') {
    return window.phantom?.solana ?? window.solana ?? null;
  }
  if (kind === 'solflare') {
    return window.solflare ?? null;
  }
  return null;
}

export function useWalletProviders(): { phantom: boolean; solflare: boolean } {
  const [available, setAvailable] = useState({ phantom: false, solflare: false });
  useEffect(() => {
    setAvailable({
      phantom: !!(window.phantom?.solana ?? window.solana),
      solflare: !!window.solflare,
    });
  }, []);
  return available;
}
