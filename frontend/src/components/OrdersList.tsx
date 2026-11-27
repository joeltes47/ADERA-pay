import { useEffect, useState } from 'react';
import { RefreshCw, Radio, ExternalLink } from 'lucide-react';
import { STATUS_NAMES, type OrderAccount, type OrderStatus } from '@/lib/instructions';
import { baseToUsdc, explorerUrl } from '@/lib/constants';
import { fetchOrders } from '@/lib/connection';
import { Empty } from './SellerTab';

const STATUS_STYLES: Record<OrderStatus, string> = {
  0: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  1: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
  2: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
};

export function OrdersList({ refreshKey, onRefresh }: { refreshKey: number; onRefresh: () => void }) {
  const [orders, setOrders] = useState<OrderAccount[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchOrders()
      .then((o) => {
        if (!cancelled) setOrders(o);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Failed to fetch orders');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-200 flex items-center gap-2">
          <Radio className="h-4 w-4 text-cyan-400" />
          Live On-Chain Orders
          <span className="text-xs font-normal text-slate-500">devnet</span>
        </h2>
        <button
          onClick={onRefresh}
          className="p-2 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
          title="Refresh"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <p className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
          Could not reach devnet: {error}
        </p>
      )}

      {orders && orders.length === 0 && (
        <Empty text="No escrow orders exist yet on devnet. Create the first offer in the Buyer tab." />
      )}

      <div className="space-y-2">
        {orders?.map((o) => (
          <a
            key={o.pubkey.toBase58()}
            href={explorerUrl(o.pubkey.toBase58())}
            target="_blank"
            rel="noreferrer"
            className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-slate-900/60 border border-slate-800 hover:border-slate-700 rounded-xl px-4 py-3 text-xs transition-colors group"
          >
            <span className="font-mono text-slate-300">#{o.orderId.toString()}</span>
            <span className="font-semibold text-emerald-400">
              {baseToUsdc(o.amount)} USDC
            </span>
            <span
              className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${STATUS_STYLES[o.status]}`}
            >
              {STATUS_NAMES[o.status]}
            </span>
            <span className="text-slate-500 font-mono">
              {short(o.buyer.toBase58())} → {short(o.seller.toBase58())}
            </span>
            <ExternalLink className="h-3 w-3 text-slate-600 group-hover:text-cyan-400 ml-auto transition-colors" />
          </a>
        ))}
      </div>
    </div>
  );
}

function short(s: string) {
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}
