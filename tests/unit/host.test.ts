import { describe, expect, it } from 'vitest';
import { hostAllowed } from '../../src/server/app.ts';

describe('hostAllowed', () => {
  it('allows loopback and IP hosts on the server port', () => {
    expect(hostAllowed('127.0.0.1:4141', 4141)).toBe(true);
    expect(hostAllowed('localhost:4141', 4141)).toBe(true);
    expect(hostAllowed('[::1]:4141', 4141)).toBe(true);
    expect(hostAllowed('192.168.1.5:4141', 4141)).toBe(true);
  });

  it('blocks a domain name that points straight at the server port', () => {
    expect(hostAllowed('evil.example:4141', 4141)).toBe(false);
    expect(hostAllowed(undefined, 4141)).toBe(false);
  });

  it('allows hosts that come through a proxy on another port', () => {
    expect(hostAllowed('4141--main--box--me.coder.example.com', 4141)).toBe(
      true,
    );
    expect(hostAllowed('proxy.example:8443', 4141)).toBe(true);
  });
});
