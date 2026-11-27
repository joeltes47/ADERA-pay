import { useState } from 'react';
import { PackageCheck, Loader2, Ban, Zap, ExternalLink } from 'lucide-react';
import {
  buildAcceptOrder,
  buildCancelOffer,
  buildConfirmDelivery,
  buildOpenDispute,
  type OrderAccount,
} from '@/lib/instructions';
import { USDC_MINT, baseToUsdc, explorerTx } from '@/lib/constants';
import { sendTransaction } from '@/lib/connection';
import type { ActiveWallet } from './WalletSwitcher';
import { ErrorNote, Section, describeError } from './BuyerTab';

interface Props {
  wallet: ActiveWallet;
  orders: OrderAccount[];
  onChanged: () => void;
}

export function SellerTab({ wallet, orders, onChanged }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastSig, setLastSig] = useState<string | null>(null);

  const myAddress = wallet.signer?.publicKey.toBase58() ?? null;
  const relevant = orders.filter(
    (o) => myAddress && o.seller.toBase58() === myAddress,
  );

  async function act(order: OrderAccount, action: 'accept' | 'deliver' | 'dispute' | 'cancel') {
    if (!wallet.signer) return;
    setError(null);
    setBusy(order.pubkey.toBase58() + action);
    try {
      const common = { actor: wallet.signer.publicKey, order, mint: USDC_MINT };
      const ix =
        action === 'accept'
          ? buildAcceptOrder({
              actor: wallet.signer.publicKey,
              orderPda: order.pubkey,
              expectedAmount: order.amount,
              expectedDeliverySecs: order.deliverySecs,
              expectedItemHash: order.itemHash,
              expectedArbiter: order.arbiter,
            })
          : action === 'deliver'
            ? buildConfirmDelivery(common)
            : action === 'dispute'
              ? buildOpenDispute({ actor: wallet.signer.publicKey, order })
              : buildCancelOffer(common);
      const sig = await sendTransaction([ix], wallet.signer, wallet.signer.publicKey);
      setLastSig(sig);
      onChanged();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <Section title="Orders for Your Store" icon={<PackageCheck className="h-4 w-4" />}>
        {!wallet.signer && <Empty text="Connect a wallet to see your orders." />}
        {wallet.signer && relevant.length === 0 && (
          <Empty text="No orders yet. When a buyer locks USDC with your address, it appears here." />
        )}
        <div className="space-y-3">
          {relevant.map((o) => {
            const key = o.pubkey.toBase58();
            const canAccept = o.status === 0;
            const canDeliver = o.status === 1;
            const canDispute = o.status === 1;
            return (
              <div
                key={key + o.orderId}
                className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3"
              >
                <OrderRow order={o} />
                <div className="flex flex-wrap gap-2">
                  {canAccept && (
                    <ActionButton
                      onClick={() => act(o, 'accept')}
                      busy={busy === key + 'accept'}
                      icon={<Zap className="h-3.5 w-3.5" />}
                      label="Accept offer"
                    />
                  )}
                  {canDeliver && (
                    <ActionButton
                      onClick={() => act(o, 'deliver')}
                      busy={busy === key + 'deliver'}
                      icon={<PackageCheck className="h-3.5 w-3.5" />}
                      label="Confirm delivery"
                    />
                  )}
                  {canDispute && (
                    <ActionButton
                      onClick={() => act(o, 'dispute')}
                      busy={busy === key + 'dispute'}
                      icon={<AlertIcon />}
                      label="Open dispute"
                      danger
                    />
                  )}
                  {canAccept && (
                    <ActionButton
                      onClick={() => act(o, 'cancel')}
                      busy={busy === key + 'cancel'}
                      icon={<Ban className="h-3.5 w-3.5" />}
                      label="Cancel offer"
                      danger
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {error && <ErrorNote text={error} />}
        {lastSig && (
          <a
            href={explorerTx(lastSig)}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1"
          >
            <ExternalLink className="h-3 w-3" /> Last transaction on Explorer
          </a>
        )}
      </Section>
    </div>
  );
}

function AlertIcon() {
  return <span className="block h-3.5 w-3.5 rounded-full border-2 border-current" />;
}

export function ActionButton({
  onClick,
  busy,
  icon,
  label,
  danger,
}: {
  onClick: () => void;
  busy: boolean;
  icon: React.ReactNode;
  label: string;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className={`px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
        danger
          ? 'bg-rose-500/10 text-rose-300 border border-rose-500/30 hover:bg-rose-500/20'
          : 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20'
      }`}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : icon}
      {busy ? 'Sending…' : label}
    </button>
  );
}

export function Empty({ text }: { text: string }) {
  return <p className="text-sm text-slate-500">{text}</p>;
}

export function OrderRow({ order }: { order: OrderAccount }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
      <span className="font-mono text-slate-300">
        #{order.orderId.toString()}
      </span>
      <span className="font-semibold text-emerald-400">
        {baseToUsdc(order.amount)} USDC
      </span>
      <span className="text-slate-500 font-mono">
        buyer {short(order.buyer.toBase58())}
      </span>
      <span className="text-slate-500 font-mono">
        arbiter {short(order.arbiter.toBase58())}
      </span>
    </div>
  );
}

function short(s: string) {
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}
