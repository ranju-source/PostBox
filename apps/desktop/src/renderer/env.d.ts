/// <reference types="vite/client" />
import type { PostboxApi } from '../shared/ipc.ts';

declare global {
  interface Window {
    postbox: PostboxApi;
  }
}
