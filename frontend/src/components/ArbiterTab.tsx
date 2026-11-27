import { useState } from 'react';
import { Scale, Loader2, ExternalLink } from 'lucide-react';
import { buildResolveDispute, type OrderAccount } from '@/lib/instructions';
import { USDC_MINT, baseToUsdc, explorerTx } from '@/lib/constants';
import { sendTransaction } from '@/lib/connection';
import type { ActiveWallet } from './WalletSwitcher';
import { ErrorNote, Section, describeError } from './BuyerTab';
import { Empty, OrderRow } from './SellerTab';

interface Props {
  wallet: ActiveWallet;
  orders: OrderAccount[];
  onChanged: () => void;
}

export function ArbiterTab({ wallet, orders, onChanged }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastSig, setLastSig] = useState<string | null>(null);

  const myAddress = wallet.signer?.publicKey.toBase58() ?? null;
  const disputed = orders.filter(
    (o) => o.status === 2 && myAddress && o.arbiter.toBase58() === myAddress,
  );

  async function resolve(order: OrderAccount, paySeller: boolean) {
    if (!wallet.signer) return;
    setError(null);
    setBusy(order.pubkey.toBase58() + (paySeller ? 'seller' : 'buyer'));
    try {
      const ix = buildResolveDispute({
        actor: wallet.signer.publicKey,
        order,
        mint: USDC_MINT,
        paySeller,
      });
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
      <Section title="Disputed Orders" icon={<Scale className="h-4 w-4" />}>
        {!wallet.signer && <Empty text="Connect the arbiter wallet to review disputes." />}
        {wallet.signer && disputed.length === 0 && (
          <Empty text="No disputes awaiting your ruling. Disputed orders where you are the arbiter appear here." />
        )}
        <div className="space-y-3">
          {disputed.map((o) => {
            const key = o.pubkey.toBase58();
            return (
              <div
                key={key + o.orderId}
                className="bg-slate-950/60 border border-amber-500/25 rounded-xl p-4 space-y-3"
              >
                <OrderRow order={o} />
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => resolve(o, true)}
                    disabled={busy !== null}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20 disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors"
                  >
                    {busy === key + 'seller' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : null}
                    Pay seller
                  </button>
                  <button
                    onClick={() => resolve(o, false)}
                    disabled={busy !== null}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium bg-rose-500/10 text-rose-300 border border-rose-500/30 hover:bg-rose-500/20 disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors"
                  >
                    {busy === key + 'buyer' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : null}
                    Refund buyer
                  </button>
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
            <ExternalLink className="h-3 w-3" /> Last ruling on Explorer
          </a>
        )}
      </Section>
    </div>
  );
}
