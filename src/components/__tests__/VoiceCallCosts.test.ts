import { describe, it, expect, vi, afterEach } from 'vitest';
import { getVoiceCallCosts, reconcileVoiceCallCost } from '../../services/api';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

afterEach(() => vi.unstubAllGlobals());

describe('voice call cost requests', () => {
  it('scopes the call list to the selected restaurant and keeps unknown prices null', async () => {
    vi.stubGlobal('localStorage', { getItem: () => '42' });
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [{ call_sid: 'CA1', entries: [{ amount: null }] }] });
    vi.stubGlobal('fetch', fetch);
    const calls = await getVoiceCallCosts();
    expect(fetch.mock.calls[0][1].headers['X-Restaurant-ID']).toBe('42');
    expect(fetch.mock.calls[0][1].credentials).toBe('include');
    expect(calls[0].entries[0].amount).toBeNull();
  });
  it('uses an authenticated POST for reconciliation and surfaces provider failures', async () => {
    vi.stubGlobal('localStorage', { getItem: () => '7' });
    const fetch = vi.fn().mockResolvedValue({ ok: false, status: 502, text: async () => '{"error":"Not ready"}' });
    vi.stubGlobal('fetch', fetch);
    await expect(reconcileVoiceCallCost('CA/other')).rejects.toThrow('Not ready');
    expect(fetch.mock.calls[0][0]).toContain('CA%2Fother/cost/reconcile');
    expect(fetch.mock.calls[0][1].method).toBe('POST');
    expect(fetch.mock.calls[0][1].headers['X-Restaurant-ID']).toBe('7');
  });
  it('separates tenant caches and labels missing amounts instead of displaying zero', () => {
    const source = readFileSync(resolve(__dirname, '../VoiceCallCosts.tsx'), 'utf8');
    expect(source).toContain("useTenantKey(['voice-call-costs'])");
    expect(source).toContain('entry.amount === null');
    expect(source).toContain('!call.complete');
    expect(source).toContain('Object.entries(call.known_subtotals)');
  });
});
