import { useState } from 'react';
import { PublicKey } from '@solana/web3.js';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Check, Ticket, Loader2, ExternalLink, AlertTriangle } from 'lucide-react';
import {
  buildMakeOffer,
  deriveOrderPda,
} from '@/lib/instructions';
import { USDC_MINT, baseToUsdc, explorerTx, usdcToBase } from '@/lib/constants';
import { generateSecret, computeCodeHash, ticketToJson } from '@/lib/qrTicket';
import { sendTransaction } from '@/lib/connection';
import type { ActiveWallet } from './WalletSwitcher';

interface Props {
  wallet: ActiveWallet;
  onOrderCreated: () => void;
}

interface TicketInfo {
  orderPda: string;
  json: string;
  signature: string;
}

export function BuyerTab({ wallet, onOrderCreated }: Props) {
  const [sellerAddr, setSellerAddr] = useState('');
  const [arbiterAddr, setArbiterAddr] = useState('');
  const [amount, setAmount] = useState('10');
  const [orderId, setOrderId] = useState('1');
  const [acceptMins, setAcceptMins] = useState('30');
  const [deliveryHours, setDeliveryHours] = useState('24');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ticket, setTicket] = useState<TicketInfo | null>(null);
  const [copied, setCopied] = useState(false);

  const isActive = wallet.kind === 'demo' || wallet.signer !== null;

  async function submit() {
    setError(null);
    setTicket(null);
    if (!wallet.signer) {
      setError('Connect a wallet first');
      return;
    }
    const seller = safePubkey(sellerAddr);
    const arbiter = safePubkey(arbiterAddr);
    if (!seller) return setError('Seller address is not a valid Solana address');
    if (!arbiter) return setError('Arbiter address is not a valid Solana address');
    const amountUsdc = Number(amount);
    if (!Number.isFinite(amountUsdc) || amountUsdc <= 0) return setError('Enter a valid USDC amount');
    const idNum = BigInt(orderId);
    if (idNum < 0n || idNum >= 2n ** 64n) return setError('Order ID must fit in u64');

    const amountBase = usdcToBase(amountUsdc);
    const [orderPda] = deriveOrderPda(wallet.signer.publicKey, seller, idNum);
    const secret = generateSecret();
    const codeHash = computeCodeHash(orderPda, secret);

    setBusy(true);
    try {
      const ixs = buildMakeOffer({
        buyer: wallet.signer.publicKey,
        seller,
        arbiter,
        mint: USDC_MINT,
        orderId: idNum,
        amount: amountBase,
        itemHash: new Uint8Array(32),
        codeHash,
        acceptSecs: BigInt(Math.max(1, Number(acceptMins) || 30) * 60),
        deliverySecs: BigInt(Math.max(1, Number(deliveryHours) || 24) * 3600),
      });
      const sig = await sendTransaction(ixs, wallet.signer, wallet.signer.publicKey);
      setTicket({
        orderPda: orderPda.toBase58(),
        json: ticketToJson(orderPda.toBase58(), secret),
        signature: sig,
      });
      onOrderCreated();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  function copyTicket() {
    if (!ticket) return;
    navigator.clipboard.writeText(ticket.json).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div className="space-y-5">
      <Section title="Create Escrow Offer" icon={<Ticket className="h-4 w-4" />}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Seller address">
            <input
              value={sellerAddr}
              onChange={(e) => setSellerAddr(e.target.value)}
              placeholder="Solana address of the seller"
              className={inputCls}
            />
          </Field>
          <Field label="Arbiter address">
            <input
              value={arbiterAddr}
              onChange={(e) => setArbiterAddr(e.target.value)}
              placeholder="Dispute resolver address"
              className={inputCls}
            />
          </Field>
          <Field label="Amount (USDC)">
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="decimal"
              className={inputCls}
            />
          </Field>
          <Field label="Order ID (u64)">
            <input
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              inputMode="numeric"
              className={inputCls}
            />
          </Field>
          <Field label="Offer expires in (minutes)">
            <input
              value={acceptMins}
              onChange={(e) => setAcceptMins(e.target.value)}
              inputMode="numeric"
              className={inputCls}
            />
          </Field>
          <Field label="Delivery window (hours)">
            <input
              value={deliveryHours}
              onChange={(e) => setDeliveryHours(e.target.value)}
              inputMode="numeric"
              className={inputCls}
            />
          </Field>
        </div>

        <button
          onClick={submit}
          disabled={busy || !isActive}
          className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-semibold text-sm transition-colors inline-flex items-center justify-center gap-2"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {busy ? 'Sending to devnet…' : 'Lock USDC in Escrow'}
        </button>

        {error && <ErrorNote text={error} />}
      </Section>

      {ticket && (
        <Section title="Delivery QR Ticket" icon={<Ticket className="h-4 w-4" />}>
          <div className="flex flex-col sm:flex-row gap-5 items-start">
            <div className="bg-white p-3 rounded-xl shrink-0 self-center sm:self-start">
              <QRCodeSVG value={ticket.json} size={168} level="M" />
            </div>
            <div className="space-y-3 min-w-0 flex-1">
              <p className="text-sm text-slate-300">
                Show this code to the rider at handoff. Scanning it releases your escrowed{' '}
                <span className="text-emerald-400 font-semibold">{baseToUsdc(usdcToBase(Number(amount) || 0))} USDC</span>{' '}
                to the seller.
              </p>
              <div className="text-xs font-mono text-slate-500 break-all bg-slate-900/70 border border-slate-800 rounded-lg p-2.5">
                {ticket.orderPda}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={copyTicket}
                  className="px-3.5 py-2 rounded-lg bg-slate-800 border border-slate-700 hover:border-emerald-500/50 text-slate-200 text-xs inline-flex items-center gap-1.5 transition-colors"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy ticket JSON'}
                </button>
                <a
                  href={explorerTx(ticket.signature)}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-2 rounded-lg bg-slate-800 border border-slate-700 hover:border-cyan-500/50 text-slate-200 text-xs inline-flex items-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> View transaction
                </a>
              </div>
            </div>
          </div>
        </Section>
      )}
    </div>
  );
}

export function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 space-y-4">
      <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
        <span className="text-emerald-400">{icon}</span>
        {title}
      </h3>
      {children}
    </div>
  );
}

export const inputCls =
  'w-full bg-slate-950/70 border border-slate-800 focus:border-emerald-500/60 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 outline-none transition-colors font-mono';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs text-slate-400">{label}</span>
      {children}
    </label>
  );
}

export function ErrorNote({ text }: { text: string }) {
  return (
    <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-2 flex items-start gap-1.5">
      <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
      {text}
    </p>
  );
}

export function safePubkey(s: string): PublicKey | null {
  try {
    return new PublicKey(s.trim());
  } catch {
    return null;
  }
}

export function describeError(e: unknown): string {
  if (e instanceof Error) {
    const msg = e.message;
    if (msg.includes('0x1')) return 'Insufficient funds — the demo wallets hold 0 SOL. Use a funded wallet or an airdropped keypair.';
    if (msg.includes('0x1771')) return 'The program rejected this instruction (custom program error).';
    if (msg.includes('blockhash')) return 'Network congestion — try again in a moment.';
    return msg.length > 220 ? msg.slice(0, 220) + '…' : msg;
  }
  return 'Unexpected error';
}
