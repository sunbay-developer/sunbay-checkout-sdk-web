/**
 * C10 — checkoutClientSecret reuse probe.
 * React Strict Mode creates, destroys and re-creates an instance with the same
 * sessionId + checkoutClientSecret. This probe checks the Dev backend allows it.
 */
import { test, expect } from '@playwright/test';
import { openHarness, setup, callHarness } from '../support/harness';
import { getHealth } from '../support/env';

test.beforeEach(async ({ page }) => {
    await openHarness(page);
});

test.afterEach(async ({ page }) => {
    await callHarness(page, 'reset').catch(() => undefined);
});

test('C10-01 same checkoutClientSecret initializes twice after destroy @p1 @c10', async ({ page }) => {
    const health = await getHealth();
    test.skip(!health.hasCredentials, 'requires sandbox credentials (test-e2e/.env.local)');

    // Create a real session once and keep its identity.
    const created = await page.evaluate(async () => {
        const res = await fetch('/api/create-session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
        });
        return (await res.json()) as { sessionId?: string; checkoutClientSecret?: string; error?: string };
    });
    expect(created.sessionId, created.error).toBeTruthy();
    expect(created.checkoutClientSecret).toBeTruthy();
    const { sessionId, checkoutClientSecret } = created as { sessionId: string; checkoutClientSecret: string };

    const first = await setup(page, { session: sessionId, checkoutClientSecret, elements: [] });
    expect(first.ok, first.error?.message).toBe(true);

    // Destroy the first instance.
    await callHarness(page, 'reset');

    // Same two values again.
    const second = await setup(page, { session: sessionId, checkoutClientSecret, elements: [] });
    expect(second.ok, `${second.error?.code}: ${second.error?.message}`).toBe(true);

    const session = await page.evaluate(() =>
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any).__sunbayHarness.instance.getSession()
    );
    expect(session.sessionId).toBe(sessionId);
});
