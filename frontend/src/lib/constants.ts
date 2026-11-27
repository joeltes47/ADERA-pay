import { PublicKey } from '@solana/web3.js';

export const PROGRAM_ID = new PublicKey(
  '8GzEXXpQXoZz1WnhqNkkWN9y8yTSifCcrfgmfSPUvwHD',
);

export const CLUSTER_URL = 'https://api.devnet.solana.com';

export const USDC_MINT = new PublicKey(
  '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
);

export const USDC_DECIMALS = 6;

export const EXPLORER = 'https://explorer.solana.com';

export function explorerUrl(address: string) {
  return `${EXPLORER}/address/${address}?cluster=devnet`;
}

export function explorerTx(signature: string) {
  return `${EXPLORER}/tx/${signature}?cluster=devnet`;
}

export function usdcToBase(amountUsdc: number): bigint {
  return BigInt(Math.round(amountUsdc * 10 ** USDC_DECIMALS));
}

export function baseToUsdc(amountBase: bigint | number): string {
  const base = BigInt(amountBase);
  const whole = base / BigInt(10 ** USDC_DECIMALS);
  const frac = base % BigInt(10 ** USDC_DECIMALS);
  const fracStr = frac.toString().padStart(USDC_DECIMALS, '0').replace(/0+$/, '');
  return fracStr ? `${whole}.${fracStr}` : `${whole}`;
}
