import { useState } from 'react';
import { ScanLine, Loader2, ExternalLink, ClipboardPaste } from 'lucide-react';
import { buildReleaseWithCode } from '@/lib/instructions';
import { USDC_MINT, baseToUsdc, explorerTx } from '@/lib/constants';
import { parseTicket } from '@/lib/qrTicket';
import { sendTransaction, fetchOrders } from '@/lib/connection';
import type { ActiveWallet } from './WalletSwitcher';
import { ErrorNote, Section, describeError } from './BuyerTab';

interface Props {
  wallet: ActiveWallet;
  onChanged: () => void;
}

export function RiderTab({ wallet, onChanged }: Props) {
  const [payload, setPayload] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function release() {
    setError(null);
    setSuccess(null);
    if (!wallet.signer) return setError('Connect a wallet first');
    let ticket;
    try {
      ticket = parseTicket(payload);
    } catch (e) {
      return setError(
        e instanceof Error
          ? `Invalid ticket: ${e.message}`
          : 'Invalid ticket JSON',
      );
    }
    setBusy(true);
    try {
      const orders = await fetchOrders();
      const order = orders.find((o) => o.pubkey.toBase58() === ticket.orderPda);
      if (!order) {
        throw new Error('Order not found on devnet for this ticket');
      }
      const ix = buildReleaseWithCode({
        actor: wallet.signer.publicKey,
        order,
        mint: USDC_MINT,
        secret: new Uint8Array(Buffer.from(ticket.secretHex, 'hex')),
      });
      const sig = await sendTransaction([ix], wallet.signer, wallet.signer.publicKey);
      setSuccess(sig);
      onChanged();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function paste() {
    try {
      setPayload(await navigator.clipboard.readText());
    } catch {
      setError('Clipboard access denied — paste manually');
    }
  }

  return (
    <div className="space-y-5">
      <Section title="Release Funds with QR Ticket" icon={<ScanLine className="h-4 w-4" />}>
        <p className="text-sm text-slate-400">
          Paste the ticket JSON from the buyer's QR code. The escrow contract
          verifies the secret against the stored code hash and pays the seller
          immediately.
        </p>
        <div className="relative">
          <textarea
            value={payload}
            onChange={(e) => setPayload(e.target.value)}
            rows={4}
            placeholder='{"orderPda": "...", "secretHex": "..."}'
            className="w-full bg-slate-950/70 border border-slate-800 focus:border-emerald-500/60 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 outline-none transition-colors font-mono resize-none"
          />
          <button
            onClick={paste}
            className="absolute top-2 right-2 p-1.5 rounded-md bg-slate-800/80 text-slate-400 hover:text-slate-200 transition-colors"
            title="Paste from clipboard"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
          </button>
        </div>
        <button
          onClick={release}
          disabled={busy || !payload.trim()}
          className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-semibold text-sm transition-colors inline-flex items-center gap-2"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanLine className="h-4 w-4" />}
          {busy ? 'Releasing…' : 'Verify & Release to Seller'}
        </button>
        {error && <ErrorNote text={error} />}
        {success && (
          <a
            href={explorerTx(success)}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1"
          >
            <ExternalLink className="h-3 w-3" /> Funds released — view transaction
          </a>
        )}
      </Section>

      {wallet.signer && (
        <p className="text-xs text-slate-500">
          Any address can relay a valid ticket — the secret itself is the
          authorization. The contract checks it against the stored code hash
          before paying the seller.
        </p>
      )}
    </div>
  );
}
