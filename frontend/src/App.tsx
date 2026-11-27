import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useActiveWallet, WalletSwitcher } from '@/components/WalletSwitcher';
import { BuyerTab } from '@/components/BuyerTab';
import { SellerTab } from '@/components/SellerTab';
import { RiderTab } from '@/components/RiderTab';
import { ArbiterTab } from '@/components/ArbiterTab';
import { OrdersList } from '@/components/OrdersList';
import { useEffect } from 'react';
import { fetchOrders } from '@/lib/connection';
import type { OrderAccount } from '@/lib/instructions';

type TabKey = 'buyer' | 'seller' | 'rider' | 'arbiter';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'buyer', label: 'Buyer' },
  { key: 'seller', label: 'Seller' },
  { key: 'rider', label: 'Rider QR' },
  { key: 'arbiter', label: 'Arbiter' },
];

export default function App() {
  const wallet = useActiveWallet();
  const [tab, setTab] = useState<TabKey>('buyer');
  const [refreshKey, setRefreshKey] = useState(0);
  const [orders, setOrders] = useState<OrderAccount[]>([]);

  const refresh = () => setRefreshKey((k) => k + 1);

  useEffect(() => {
    let cancelled = false;
    fetchOrders()
      .then((o) => {
        if (!cancelled) setOrders(o);
      })
      .catch(() => {
        // OrdersList surfaces fetch errors separately
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(60rem 30rem at 50% -10rem, rgba(16,185,129,0.08), transparent)',
        }}
      />
      <div className="relative max-w-3xl mx-auto px-4 py-8 sm:py-12">
        <header className="space-y-5 mb-8">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">Adera Pay</h1>
              <p className="text-xs text-slate-500">
                Non-custodial USDC escrow for social commerce · Solana Devnet
              </p>
            </div>
          </div>
          <WalletSwitcher {...wallet} />
        </header>

        <nav className="grid grid-cols-4 gap-1.5 mb-6 bg-slate-900/60 border border-slate-800 rounded-xl p-1.5">
          {TABS.map(({ key, label }) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`py-2 rounded-lg text-xs sm:text-sm font-medium transition-all ${
                tab === key
                  ? 'bg-slate-700/80 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <main className="space-y-8">
          {tab === 'buyer' && <BuyerTab wallet={wallet.active} onOrderCreated={refresh} />}
          {tab === 'seller' && (
            <SellerTab wallet={wallet.active} orders={orders} onChanged={refresh} />
          )}
          {tab === 'rider' && <RiderTab wallet={wallet.active} onChanged={refresh} />}
          {tab === 'arbiter' && (
            <ArbiterTab wallet={wallet.active} orders={orders} onChanged={refresh} />
          )}

          <hr className="border-slate-800/70" />
          <OrdersList refreshKey={refreshKey} onRefresh={refresh} />
        </main>

        <footer className="mt-10 text-center text-[11px] text-slate-600">
          Testnet software — funds locked in escrow are devnet USDC with no real value.
        </footer>
      </div>
    </div>
  );
}
