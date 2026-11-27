import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
  VersionedTransaction,
} from '@solana/web3.js';
import { CLUSTER_URL, PROGRAM_ID, USDC_MINT } from './constants';
import { decodeOrder, type OrderAccount } from './instructions';

export function getConnection(): Connection {
  return new Connection(CLUSTER_URL, 'confirmed');
}

export async function fetchOrders(): Promise<OrderAccount[]> {
  const conn = getConnection();
  const resp = await conn.getProgramAccounts(PROGRAM_ID, {
    filters: [
      {
        dataSize: 218,
      },
    ],
  });
  return resp
    .map(({ pubkey, account }) => decodeOrder(pubkey, account.data))
    .sort((a, b) => (a.orderId < b.orderId ? 1 : -1));
}

export async function sendTransaction(
  ixs: TransactionInstruction[],
  signers: { publicKey: PublicKey; signTransaction: <T extends Transaction | VersionedTransaction>(tx: T) => Promise<T> } | null,
  feePayer: PublicKey,
): Promise<string> {
  const conn = getConnection();
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash();
  const tx = new Transaction({ feePayer, blockhash, lastValidBlockHeight });
  for (const i of ixs) tx.add(i);

  if (signers) {
    const signed = await signers.signTransaction(tx);
    const sig = await conn.sendRawTransaction(signed.serialize());
    await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight });
    return sig;
  }

  throw new Error('No signer available');
}
