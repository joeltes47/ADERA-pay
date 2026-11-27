import { PublicKey } from '@solana/web3.js';
import { sha256 } from 'js-sha256';

export interface QrTicket {
  orderPda: string;
  secretHex: string;
}

export function generateSecret(): Uint8Array {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytes;
}

export function computeCodeHash(orderPda: PublicKey, secret: Uint8Array): Uint8Array {
  const combined = Buffer.concat([orderPda.toBuffer(), Buffer.from(secret)]);
  return new Uint8Array(sha256.arrayBuffer(combined));
}

export function ticketToJson(orderPda: string, secret: Uint8Array): string {
  return JSON.stringify({
    orderPda,
    secretHex: Buffer.from(secret).toString('hex'),
  });
}

export function parseTicket(json: string): QrTicket {
  const trimmed = json.trim();
  const parsed = JSON.parse(trimmed) as { orderPda?: string; secretHex?: string };
  if (!parsed.orderPda || !parsed.secretHex) {
    throw new Error('Missing orderPda or secretHex');
  }
  const orderPda = new PublicKey(parsed.orderPda);
  const secretHex = parsed.secretHex.replace(/^0x/, '');
  if (!/^[0-9a-fA-F]{64}$/.test(secretHex)) {
    throw new Error('secretHex must be 32 bytes (64 hex chars)');
  }
  return {
    orderPda: parsed.orderPda,
    secretHex,
  };
}
