import { Keypair, PublicKey } from '@solana/web3.js';
import { useEffect, useState } from 'react';

export type DemoRole = 'buyer' | 'seller' | 'arbiter';

const STORAGE_KEY = 'aderapay.demo_wallets_v1';

export interface DemoWallets {
  buyer: Keypair;
  seller: Keypair;
  arbiter: Keypair;
}

interface Serialized {
  buyer: string;
  seller: string;
  arbiter: string;
}

function serialize(w: DemoWallets): Serialized {
  return {
    buyer: Buffer.from(w.buyer.secretKey).toString('base64'),
    seller: Buffer.from(w.seller.secretKey).toString('base64'),
    arbiter: Buffer.from(w.arbiter.secretKey).toString('base64'),
  };
}

function deserialize(s: Serialized): DemoWallets | null {
  try {
    return {
      buyer: Keypair.fromSecretKey(Buffer.from(s.buyer, 'base64')),
      seller: Keypair.fromSecretKey(Buffer.from(s.seller, 'base64')),
      arbiter: Keypair.fromSecretKey(Buffer.from(s.arbiter, 'base64')),
    };
  } catch {
    return null;
  }
}

function generate(): DemoWallets {
  return {
    buyer: Keypair.generate(),
    seller: Keypair.generate(),
    arbiter: Keypair.generate(),
  };
}

export function loadDemoWallets(): DemoWallets {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = deserialize(JSON.parse(raw));
      if (parsed) return parsed;
    }
  } catch {
    // fall through to regenerate
  }
  const fresh = generate();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serialize(fresh)));
  } catch {
    // storage unavailable; keep in-memory only
  }
  return fresh;
}

export function resetDemoWallets(): DemoWallets {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  return loadDemoWallets();
}

export function useDemoWallets(): {
  wallets: DemoWallets;
  reset: () => void;
} {
  const [wallets, setWallets] = useState<DemoWallets>(() => loadDemoWallets());
  useEffect(() => {}, []);
  return {
    wallets,
    reset: () => setWallets(resetDemoWallets()),
  };
}

export function shortAddress(pk: PublicKey | string): string {
  const s = typeof pk === 'string' ? pk : pk.toBase58();
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}
