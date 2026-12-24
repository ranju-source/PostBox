import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ protocol: {} }));
const { mayReachNetwork } = await import('../src/main/lockdown.ts');
const { previewPolicy } = await import('../src/main/protocols.ts');

const APP = 'postbox-app://app/';
const PREVIEW = 'postbox-preview://response/1';
const REMOTE = `${PREVIEW}?remote=1`;

describe('network filter of the window', () => {
  it.each([
    ['the app itself', APP, 'mainFrame', APP, true],
    ['a preview', PREVIEW, 'subFrame', APP, true],
    ['an image in the app', 'https://host/a.png', 'image', APP, false],
    ['a fetch in the app', 'https://host/', 'xhr', APP, false],
    ['an image in a preview', 'https://host/a.png', 'image', PREVIEW, false],
    ['an image after the user allowed it', 'https://host/a.png', 'image', REMOTE, true],
    ['a style after the user allowed it', 'https://host/a.css', 'stylesheet', REMOTE, true],
    ['a script after the user allowed images', 'https://host/a.js', 'script', REMOTE, false],
    ['a frame after the user allowed images', 'https://host/', 'subFrame', REMOTE, false],
    ['an image without a frame', 'https://host/a.png', 'image', undefined, false],
    ['a page that imitates the preview address', 'https://host/a.png', 'image', 'https://x/?remote=1', false],
  ])('handles %s', (_case, url, resourceType, frameUrl, expected) => {
    expect(mayReachNetwork({ url, resourceType, frameUrl }, undefined)).toBe(expected);
  });

  it('allows the development server only while developing', () => {
    const request = { url: 'http://localhost:5173/main.tsx', resourceType: 'script', frameUrl: APP };
    expect(mayReachNetwork(request, 'http://localhost:5173')).toBe(true);
    expect(mayReachNetwork({ ...request, url: 'ws://localhost:5173/' }, 'http://localhost:5173')).toBe(true);
    expect(mayReachNetwork(request, undefined)).toBe(false);
  });
});

describe('preview policy', () => {
  it.each([false, true])('never allows scripts, forms or frames (remote: %s)', (remote) => {
    const policy = previewPolicy(remote);
    expect(policy).toMatch(/^sandbox;/);
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("form-action 'none'");
    expect(policy).not.toMatch(/script-src|frame-src|connect-src|allow-/);
  });

  it('allows remote images and styles only on request', () => {
    expect(previewPolicy(false)).not.toContain('http');
    expect(previewPolicy(true)).toContain('img-src http: https: data:');
  });
});
