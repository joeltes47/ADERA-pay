import { Buffer } from 'buffer';

if (typeof window !== 'undefined') {
  window.Global = window.Global ?? window;
  window.Buffer = window.Buffer ?? Buffer;
  window.process = window.process ?? { env: {} };
}