import BN from "bn.js";
import assert from "assert";
import * as web3 from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";
// Solana Playground client test (paste into tests/anchor.test.ts).
// Needs: devnet cluster, about 0.1 devnet SOL and 1 devnet USDC in the Playground wallet.
import {
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction,
  getAccount,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import type { Rules } from "../target/types/rules";

const USDC = new web3.PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const AMOUNT = new BN(100_000); // 0.1 USDC (6 decimals)

function sha256(data: Uint8Array): Buffer {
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
  return Buffer.from(out);
}

async function expectError(promise: Promise<unknown>, name: string) {
  try {
    await promise;
  } catch (e: any) {
    const text = `${e} ${(e.logs ?? []).join(" ")} ${e?.error?.errorCode?.code ?? ""}`;
    assert.ok(text.includes(name), `expected ${name}, got ${text}`);
    return;
  }
  assert.fail(`expected ${name}, but the transaction succeeded`);
}

describe("adera pay", () => {
  // Configure the client to use the local cluster
  anchor.setProvider(anchor.AnchorProvider.env());

  const program = anchor.workspace.Rules as anchor.Program<Rules>;
  
  const buyer = program.provider.publicKey;
  const seller = new web3.Keypair();
  const arbiter = new web3.Keypair();
  const buyerToken = getAssociatedTokenAddressSync(USDC, buyer);
  const sellerToken = getAssociatedTokenAddressSync(USDC, seller.publicKey);

  async function newOrder() {
    const id = new BN(Date.now());
    const [order] = web3.PublicKey.findProgramAddressSync(
      [Buffer.from("order"), buyer.toBuffer(), seller.publicKey.toBuffer(), id.toArrayLike(Buffer, "le", 8)],
      program.programId
    );
    const [vault] = web3.PublicKey.findProgramAddressSync(
      [Buffer.from("vault"), order.toBuffer()],
      program.programId
    );
    // The buyer keeps this secret. The delivery QR code carries it.
    const code = Buffer.from(new web3.Keypair().secretKey.slice(0, 32));
    const codeHash = sha256(Buffer.concat([order.toBuffer(), code]));
    const itemHash = sha256(Buffer.from("iPhone 15, 128GB, black"));

    await program.methods
      .makeOffer(id, AMOUNT, Array.from(itemHash), Array.from(codeHash), new BN(7200), new BN(86400))
      .accounts({
        buyer,
        seller: seller.publicKey,
        arbiter: arbiter.publicKey,
        mint: USDC,
        order,
        vault,
        buyerToken,
        sellerToken,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: web3.SystemProgram.programId,
        rent: web3.SYSVAR_RENT_PUBKEY,
      })
      .preInstructions([
        createAssociatedTokenAccountIdempotentInstruction(buyer, sellerToken, seller.publicKey, USDC),
      ])
      .rpc();

    const settle = (actor: web3.PublicKey) => ({
      actor,
      order,
      buyer,
      mint: USDC,
      vault,
      buyerToken,
      sellerToken,
      tokenProgram: TOKEN_PROGRAM_ID,
    });
    return { order, vault, code, itemHash, settle };
  }

  const balance = async (account: web3.PublicKey) =>
    (await getAccount(program.provider.connection, account, "confirmed")).amount;

  it("cancel returns the money to the buyer", async () => {
    const before = await balance(buyerToken);
    const o = await newOrder();
    assert.equal(await balance(o.vault), BigInt(AMOUNT.toString()));
    await program.methods.cancelOffer().accounts(o.settle(buyer)).rpc();
    assert.equal(await balance(buyerToken), before);
  });

  it("offer, accept, wrong code rejected, right code pays the seller", async () => {
    const o = await newOrder();

    // Cannot release before the seller accepts.
    await expectError(
      program.methods.releaseWithCode(Array.from(o.code)).accounts(o.settle(buyer)).rpc(),
      "WrongPhase"
    );

    await program.methods
      .acceptOrder(AMOUNT, new BN(86400), Array.from(o.itemHash), arbiter.publicKey)
      .accounts({ actor: seller.publicKey, order: o.order })
      .signers([seller])
      .rpc();

    // Buyer cannot pull the money back during the delivery window.
    await expectError(
      program.methods.refundExpired().accounts(o.settle(buyer)).rpc(),
      "TooEarly"
    );
    await expectError(
      program.methods.releaseWithCode(Array.from(Buffer.alloc(32))).accounts(o.settle(buyer)).rpc(),
      "WrongCode"
    );

    await program.methods.releaseWithCode(Array.from(o.code)).accounts(o.settle(buyer)).rpc();
    assert.equal(await balance(sellerToken), BigInt(AMOUNT.toString()));
  });
});
