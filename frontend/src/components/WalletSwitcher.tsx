import { useState } from 'react';
import { PublicKey, Transaction, VersionedTransaction } from '@solana/web3.js';
import { useEffect, useMemo } from 'react';
import { ShieldCheck, RefreshCw, Copy, Check } from 'lucide-react';
import { loadDemoWallets, resetDemoWallets, shortAddress, type DemoRole } from '@/lib/demoWallets';
import { getProvider, useWalletProviders, type WalletKind, type WalletSigner } from '@/lib/wallet';

export interface ActiveWallet {
  kind: WalletKind;
  label: string;
  signer: WalletSigner | null;
  address: string | null;
  demoRole: DemoRole | null;
  demoKeypair: PublicKey | null;
}

export function useActiveWallet(): {
  active: ActiveWallet;
  walletKind: WalletKind;
  demoRole: DemoRole;
  setWalletKind: (k: WalletKind) => void;
  setDemoRole: (r: DemoRole) => void;
  demoAddresses: Record<DemoRole, string>;
  resetDemo: () => void;
  connectError: string | null;
} {
  const { phantom, solflare } = useWalletProviders();
  const [available, setAvailable] = useState({ phantom: false, solflare: false });
  const [demoWallets, setDemoWallets] = useState(() => loadDemoWallets());
  const [walletKind, setWalletKind] = useState<WalletKind>('demo');
  const [demoRole, setDemoRole] = useState<DemoRole>('buyer');
  const [connected, setConnected] = useState<WalletSigner | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);

  useEffect(() => {
    setAvailable({ phantom, solflare });
  }, [phantom, solflare]);

  useEffect(() => {
    setConnected(null);
    setConnectError(null);
    if (walletKind === 'demo') return;
    const provider = getProvider(walletKind);
    if (!provider) {
      setConnectError(`${walletKind === 'phantom' ? 'Phantom' : 'Solflare'} extension not detected — use Demo Wallets instead`);
      return;
    }
    let cancelled = false;
    provider
      .connect()
      .then((res) => {
        if (cancelled) return;
        const pk = res?.publicKey ?? provider.publicKey;
        if (!pk) {
          setConnectError('Wallet did not return an account');
          return;
        }
        setConnected({ publicKey: pk, signTransaction: provider.signTransaction });
      })
      .catch(() => {
        if (!cancelled) setConnectError('Wallet connection was rejected');
      });
    return () => {
      cancelled = true;
    };
  }, [walletKind]);

  const active: ActiveWallet = useMemo(() => {
    if (walletKind === 'demo') {
      const kp = demoWallets[demoRole];
      return {
        kind: 'demo',
        label: `Demo ${demoRole.charAt(0).toUpperCase() + demoRole.slice(1)}`,
        signer: {
          publicKey: kp.publicKey,
          signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => {
            if (tx instanceof Transaction) {
              tx.sign(kp);
              return tx;
            }
            throw new Error('Unsupported transaction type for demo signer');
          },
        },
        address: kp.publicKey.toBase58(),
        demoRole,
        demoKeypair: kp.publicKey,
      };
    }
    return {
      kind: walletKind,
      label: walletKind === 'phantom' ? 'Phantom' : 'Solflare',
      signer: connected,
      address: connected ? connected.publicKey.toBase58() : null,
      demoRole: null,
      demoKeypair: null,
    };
  }, [walletKind, demoRole, demoWallets, connected]);

  const demoAddresses: Record<DemoRole, string> = {
    buyer: demoWallets.buyer.publicKey.toBase58(),
    seller: demoWallets.seller.publicKey.toBase58(),
    arbiter: demoWallets.arbiter.publicKey.toBase58(),
  };

  return {
    active,
    walletKind,
    demoRole,
    setWalletKind,
    setDemoRole,
    demoAddresses,
    resetDemo: () => setDemoWallets(resetDemoWallets()),
    connectError,
  };
}

export function WalletSwitcher({
  active,
  walletKind,
  demoRole,
  setWalletKind,
  setDemoRole,
  demoAddresses,
  resetDemo,
  connectError,
}: ReturnType<typeof useActiveWallet>) {
  const [copied, setCopied] = useState(false);

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { k: 'demo' as const, label: 'Demo Wallets' },
            { k: 'phantom' as const, label: 'Phantom' },
            { k: 'solflare' as const, label: 'Solflare' },
          ]
        ).map(({ k, label }) => (
          <button
            key={k}
            onClick={() => setWalletKind(k)}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition-all ${
              walletKind === k
                ? 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/25'
                : 'bg-slate-800/60 text-slate-300 hover:bg-slate-700/60 border border-slate-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {walletKind === 'demo' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 uppercase tracking-wider">Act as</span>
            {(['buyer', 'seller', 'arbiter'] as const).map((r) => (
              <button
                key={r}
                onClick={() => setDemoRole(r)}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono capitalize transition-colors ${
                  demoRole === r
                    ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/50'
                    : 'bg-slate-800/60 text-slate-400 border border-slate-700 hover:border-slate-600'
                }`}
              >
                {r}
              </button>
            ))}
            <button
              onClick={resetDemo}
              className="px-3 py-1.5 rounded-lg text-xs bg-slate-800/60 text-slate-400 border border-slate-700 hover:border-rose-500/50 hover:text-rose-300 transition-colors inline-flex items-center gap-1.5"
              title="Generate fresh keypairs"
            >
              <RefreshCw className="h-3 w-3" /> Regenerate
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-[11px] font-mono text-slate-500">
            {(['buyer', 'seller', 'arbiter'] as const).map((r) => (
              <span key={r} className="truncate">
                {r}: {shortAddress(demoAddresses[r])}
              </span>
            ))}
          </div>
        </div>
      )}

      {walletKind !== 'demo' && connectError && (
        <p className="text-xs text-amber-400 flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5" /> {connectError}
        </p>
      )}

      {active.address && (
        <div className="flex items-center justify-between bg-slate-900/60 border border-slate-800 px-3 py-2 rounded-lg">
          <div className="space-y-0.5 overflow-hidden pr-2">
            <p className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">
              {active.label} {active.kind !== 'demo' && '(connected)'}
            </p>
            <p className="text-xs text-slate-300 font-mono break-all select-all">
              {active.address}
            </p>
          </div>
          <button
            onClick={() => handleCopy(active.address!)}
            className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-md border border-slate-700 transition-colors shrink-0"
            title="Copy full address"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
          </button>
        </div>
      )}
    </div>
  );
}