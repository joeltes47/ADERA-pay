import {
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  TransactionInstruction,
} from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountInstruction,
} from '@solana/spl-token';
import { PROGRAM_ID } from './constants';

export type OrderStatus = 0 | 1 | 2;

export const STATUS_NAMES: Record<OrderStatus, string> = {
  0: 'Pending',
  1: 'Active',
  2: 'Disputed',
};

export interface OrderAccount {
  pubkey: PublicKey;
  buyer: PublicKey;
  seller: PublicKey;
  arbiter: PublicKey;
  orderId: bigint;
  amount: bigint;
  itemHash: Uint8Array;
  codeHash: Uint8Array;
  status: OrderStatus;
  acceptDeadline: bigint;
  deliverySecs: bigint;
  deliveryDeadline: bigint;
  disputeDeadline: bigint;
  bump: number;
}

export function leU64(value: bigint | number): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(value));
  return buf;
}

export function leI64(value: bigint | number): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigInt64LE(BigInt(value));
  return buf;
}

export function deriveOrderPda(
  buyer: PublicKey,
  seller: PublicKey,
  orderId: bigint,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [
      Buffer.from('order'),
      buyer.toBuffer(),
      seller.toBuffer(),
      leU64(orderId),
    ],
    PROGRAM_ID,
  );
}

export function deriveVaultPda(orderPda: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from('vault'), orderPda.toBuffer()],
    PROGRAM_ID,
  );
}

// Precomputed 8-byte sha256("global:<name>") Anchor discriminators
const DISC: Record<string, Buffer> = {
  make_offer: Buffer.from([0xd6, 0x62, 0x61, 0x23, 0x3b, 0x0c, 0x2c, 0xb2]),
  accept_order: Buffer.from([0x76, 0x9d, 0x3e, 0x27, 0xef, 0xea, 0xe7, 0xc1]),
  release_with_code: Buffer.from([0x5a, 0xc5, 0x21, 0x89, 0xe7, 0xaa, 0xd5, 0x09]),
  cancel_offer: Buffer.from([0x5c, 0xcb, 0xdf, 0x28, 0x5c, 0x59, 0x35, 0x77]),
  confirm_delivery: Buffer.from([0x0b, 0x6d, 0xe3, 0x35, 0xb3, 0xbe, 0x58, 0x9b]),
  open_dispute: Buffer.from([0x89, 0x19, 0x63, 0x77, 0x17, 0xdf, 0xa1, 0x2a]),
  resolve_dispute: Buffer.from([0xe7, 0x06, 0xca, 0x06, 0x60, 0x67, 0x0c, 0xe6]),
};

function ix(name: string, data: Buffer, keys: TransactionInstruction['keys']) {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys,
    data: Buffer.concat([DISC[name], data]),
  });
}

export function buildMakeOffer(params: {
  buyer: PublicKey;
  seller: PublicKey;
  arbiter: PublicKey;
  mint: PublicKey;
  orderId: bigint;
  amount: bigint;
  itemHash: Uint8Array;
  codeHash: Uint8Array;
  acceptSecs: bigint;
  deliverySecs: bigint;
}): TransactionInstruction[] {
  const { buyer, seller, arbiter, mint } = params;
  const [orderPda] = deriveOrderPda(buyer, seller, params.orderId);
  const [vaultPda] = deriveVaultPda(orderPda);
  const buyerAta = getAssociatedTokenAddressSync(mint, buyer);
  const sellerAta = getAssociatedTokenAddressSync(mint, seller);

  const createSellerAta = createAssociatedTokenAccountInstruction(
    buyer,
    sellerAta,
    seller,
    mint,
  );

  const data = Buffer.concat([
    leU64(params.orderId),
    leU64(params.amount),
    Buffer.from(params.itemHash),
    Buffer.from(params.codeHash),
    leI64(params.acceptSecs),
    leI64(params.deliverySecs),
  ]);

  const main = ix('make_offer', data, [
    { pubkey: buyer, isSigner: true, isWritable: true },
    { pubkey: seller, isSigner: false, isWritable: false },
    { pubkey: arbiter, isSigner: false, isWritable: false },
    { pubkey: mint, isSigner: false, isWritable: false },
    { pubkey: orderPda, isSigner: false, isWritable: true },
    { pubkey: vaultPda, isSigner: false, isWritable: true },
    { pubkey: buyerAta, isSigner: false, isWritable: true },
    { pubkey: sellerAta, isSigner: false, isWritable: false },
    { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: ASSOCIATED_TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
  ]);

  return [createSellerAta, main];
}

export function buildAcceptOrder(params: {
  actor: PublicKey;
  orderPda: PublicKey;
  expectedAmount: bigint;
  expectedDeliverySecs: bigint;
  expectedItemHash: Uint8Array;
  expectedArbiter: PublicKey;
}): TransactionInstruction {
  const data = Buffer.concat([
    leU64(params.expectedAmount),
    leI64(params.expectedDeliverySecs),
    Buffer.from(params.expectedItemHash),
    params.expectedArbiter.toBuffer(),
  ]);
  return ix('accept_order', data, [
    { pubkey: params.actor, isSigner: true, isWritable: false },
    { pubkey: params.orderPda, isSigner: false, isWritable: true },
  ]);
}

export function buildReleaseWithCode(params: {
  actor: PublicKey;
  order: OrderAccount;
  mint: PublicKey;
  secret: Uint8Array;
}): TransactionInstruction {
  const { order, mint } = params;
  const [vaultPda] = deriveVaultPda(order.pubkey);
  const buyerAta = getAssociatedTokenAddressSync(mint, order.buyer);
  const sellerAta = getAssociatedTokenAddressSync(mint, order.seller);
  return ix('release_with_code', Buffer.from(params.secret), [
    { pubkey: params.actor, isSigner: true, isWritable: false },
    { pubkey: order.pubkey, isSigner: false, isWritable: true },
    { pubkey: order.buyer, isSigner: false, isWritable: true },
    { pubkey: mint, isSigner: false, isWritable: false },
    { pubkey: vaultPda, isSigner: false, isWritable: true },
    { pubkey: buyerAta, isSigner: false, isWritable: true },
    { pubkey: sellerAta, isSigner: false, isWritable: true },
    { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
  ]);
}

export function buildCancelOffer(params: {
  actor: PublicKey;
  order: OrderAccount;
  mint: PublicKey;
}): TransactionInstruction {
  const { order, mint } = params;
  const [vaultPda] = deriveVaultPda(order.pubkey);
  const buyerAta = getAssociatedTokenAddressSync(mint, order.buyer);
  return ix('cancel_offer', Buffer.alloc(0), [
    { pubkey: params.actor, isSigner: true, isWritable: false },
    { pubkey: order.pubkey, isSigner: false, isWritable: true },
    { pubkey: order.buyer, isSigner: false, isWritable: true },
    { pubkey: mint, isSigner: false, isWritable: false },
    { pubkey: vaultPda, isSigner: false, isWritable: true },
    { pubkey: buyerAta, isSigner: false, isWritable: true },
    { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
  ]);
}

export function buildConfirmDelivery(params: {
  actor: PublicKey;
  order: OrderAccount;
  mint: PublicKey;
}): TransactionInstruction {
  const { order, mint } = params;
  const [vaultPda] = deriveVaultPda(order.pubkey);
  const buyerAta = getAssociatedTokenAddressSync(mint, order.buyer);
  const sellerAta = getAssociatedTokenAddressSync(mint, order.seller);
  return ix('confirm_delivery', Buffer.alloc(0), [
    { pubkey: params.actor, isSigner: true, isWritable: false },
    { pubkey: order.pubkey, isSigner: false, isWritable: true },
    { pubkey: order.buyer, isSigner: false, isWritable: true },
    { pubkey: order.seller, isSigner: false, isWritable: true },
    { pubkey: mint, isSigner: false, isWritable: false },
    { pubkey: vaultPda, isSigner: false, isWritable: true },
    { pubkey: buyerAta, isSigner: false, isWritable: true },
    { pubkey: sellerAta, isSigner: false, isWritable: true },
    { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
  ]);
}

export function buildOpenDispute(params: {
  actor: PublicKey;
  order: OrderAccount;
}): TransactionInstruction {
  return ix('open_dispute', Buffer.alloc(0), [
    { pubkey: params.actor, isSigner: true, isWritable: false },
    { pubkey: params.order.pubkey, isSigner: false, isWritable: true },
  ]);
}

export function buildResolveDispute(params: {
  actor: PublicKey;
  order: OrderAccount;
  mint: PublicKey;
  paySeller: boolean;
}): TransactionInstruction {
  const { order, mint } = params;
  const [vaultPda] = deriveVaultPda(order.pubkey);
  const buyerAta = getAssociatedTokenAddressSync(mint, order.buyer);
  const sellerAta = getAssociatedTokenAddressSync(mint, order.seller);
  const data = Buffer.from([params.paySeller ? 1 : 0]);
  return ix('resolve_dispute', data, [
    { pubkey: params.actor, isSigner: true, isWritable: false },
    { pubkey: order.pubkey, isSigner: false, isWritable: true },
    { pubkey: order.buyer, isSigner: false, isWritable: true },
    { pubkey: order.seller, isSigner: false, isWritable: true },
    { pubkey: mint, isSigner: false, isWritable: false },
    { pubkey: vaultPda, isSigner: false, isWritable: true },
    { pubkey: buyerAta, isSigner: false, isWritable: true },
    { pubkey: sellerAta, isSigner: false, isWritable: true },
    { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
  ]);
}

// Order account layout (218 bytes):
// 8 disc, 32 buyer, 32 seller, 32 arbiter, 8 order_id,
// 8 amount, 32 item_hash, 32 code_hash, 1 status,
// 8 accept_deadline, 8 delivery_secs, 8 delivery_deadline,
// 8 dispute_deadline, 1 bump
export function decodeOrder(pubkey: PublicKey, data: Buffer): OrderAccount {
  let off = 8;
  const readPub = () => {
    const p = new PublicKey(data.subarray(off, off + 32));
    off += 32;
    return p;
  };
  const readU64 = () => {
    const v = data.readBigUInt64LE(off);
    off += 8;
    return v;
  };
  const read32 = () => {
    const v = new Uint8Array(data.subarray(off, off + 32));
    off += 32;
    return v;
  };
  const buyer = readPub();
  const seller = readPub();
  const arbiter = readPub();
  const orderId = readU64();
  const amount = readU64();
  const itemHash = read32();
  const codeHash = read32();
  const status = data.readUInt8(off) as OrderStatus;
  off += 1;
  const acceptDeadline = readU64();
  const deliverySecs = readU64();
  const deliveryDeadline = readU64();
  const disputeDeadline = readU64();
  const bump = data.readUInt8(off);
  return {
    pubkey,
    buyer,
    seller,
    arbiter,
    orderId,
    amount,
    itemHash,
    codeHash,
    status,
    acceptDeadline,
    deliverySecs,
    deliveryDeadline,
    disputeDeadline,
    bump,
  };
}
