import BN from "bn.js";
import * as web3 from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";
import * as anchor from "@coral-xyz/anchor";
import { Keypair, PublicKey, SystemProgram, SYSVAR_RENT_PUBKEY } from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction,
} from "@solana/spl-token";
import type { Rules } from "../target/types/rules";

// Configure the client to use the local cluster
anchor.setProvider(anchor.AnchorProvider.env());

const program = anchor.workspace.Rules as anchor.Program<Rules>;


const USDC_MINT = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");

function sha256(data: Uint8Array): number[] {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const l = data.length * 8;
  const padLen = (((data.length + 8) >> 6) + 1) * 64;
  const buf = new Uint8Array(padLen);
  buf.set(data);
  buf[data.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(padLen - 4, l >>> 0, false);
  view.setUint32(padLen - 8, Math.floor(l / 0x100000000), false);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < padLen; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H = H.map((v, idx) => (v + [a, b, c, d, e, f, g, h][idx]) >>> 0);
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  H.forEach((v, idx) => outView.setUint32(idx * 4, v, false));
  return Array.from(out);
}


async function runDemo() {
  const buyer = program.provider.wallet.payer;
  const seller = Keypair.generate();
  const arbiter = Keypair.generate();

  console.log("Program ID:", program.programId.toString());
  console.log("Buyer:", buyer.publicKey.toString());
  console.log("Seller:", seller.publicKey.toString());

  // 1. Derive Order and Vault PDAs
  const orderId = new anchor.BN(Date.now());
  const [orderPda] = PublicKey.findProgramAddressSync(
    [
      Buffer.from("order"),
      buyer.publicKey.toBuffer(),
      seller.publicKey.toBuffer(),
      orderId.toArrayLike(Buffer, "le", 8),
    ],
    program.programId
  );
  const [vaultPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("vault"), orderPda.toBuffer()],
    program.programId
  );

  // 2. Generate item_hash and secret delivery QR code_hash using Anchor's sha256 + Keypair entropy
  const itemHash = sha256(Buffer.from("iPhone 15 Case - Addis Ababa Delivery"));
  const secretCode = Keypair.generate().secretKey.slice(0, 32);
  const codeHash = sha256(Buffer.concat([orderPda.toBuffer(), Buffer.from(secretCode)]));

  const buyerToken = getAssociatedTokenAddressSync(USDC_MINT, buyer.publicKey);
  const sellerToken = getAssociatedTokenAddressSync(USDC_MINT, seller.publicKey);

  // 3. Make Offer (locks 1 USDC = 1_000_000 base units)
  const amount = new anchor.BN(1_000_000);
  const acceptSecs = new anchor.BN(3600);
  const deliverySecs = new anchor.BN(7200);

  console.log("\n1. Sending make_offer...");
  const createSellerAtaIx = createAssociatedTokenAccountIdempotentInstruction(
    buyer.publicKey,
    sellerToken,
    seller.publicKey,
    USDC_MINT
  );

  const tx1 = await program.methods
    .makeOffer(orderId, amount, itemHash, codeHash, acceptSecs, deliverySecs)
    .accounts({
      buyer: buyer.publicKey,
      seller: seller.publicKey,
      arbiter: arbiter.publicKey,
      mint: USDC_MINT,
      order: orderPda,
      vault: vaultPda,
      buyerToken,
      sellerToken,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
      rent: SYSVAR_RENT_PUBKEY,
    })
    .preInstructions([createSellerAtaIx])
    .rpc();
  console.log("Offer created! https://solana.com" + tx1 + "?cluster=devnet");

  // 4. Seller Accepts Order
  console.log("\n2. Seller accepting order...");
  const tx2 = await program.methods
    .acceptOrder(amount, deliverySecs, itemHash, arbiter.publicKey)
    .accounts({
      actor: seller.publicKey,
      order: orderPda,
    })
    .signers([seller])
    .rpc();
  console.log("Order accepted! https://solana.com" + tx2 + "?cluster=devnet");

  // 5. Delivery Rider Releases Funds via QR Secret Code
  console.log("\n3. Rider submitting delivery code...");
  const tx3 = await program.methods
    .releaseWithCode(Array.from(secretCode))
    .accounts({
      actor: buyer.publicKey,
      order: orderPda,
      buyer: buyer.publicKey,
      mint: USDC_MINT,
      vault: vaultPda,
      buyerToken,
      sellerToken,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .rpc();
  console.log("Funds released & vault closed! https://solana.com" + tx3 + "?cluster=devnet");
}

runDemo().catch(console.error);
