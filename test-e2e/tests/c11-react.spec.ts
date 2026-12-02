/**
 * C11 — React SDK (@sunbay/checkout-sdk-react) on a real hosted runtime.
 * See ../test-cases.md §12. The merchant page is a React app (harness/react-app.tsx) built
 * with CheckoutProvider + Element components. Card entry goes directly into the hosted field
 * iframes (SDK-bypassing); the merchant page, harness state and messages must never see it.
 */
import { test, expect, type Page } from '@playwright/test';
import { HARNESS_ORIGIN, HOSTED_ORIGIN, getHealth } from '../support/env';
import { fillCardAcrossIframes, slotFrame, slotIframeCount } from '../support/harness';
import { SANDBOX_CARD_DEFAULT, type SandboxCard } from '../fixtures/test-cards';

interface HarnessEvent {
    source: string;
    name: string;
    payload: unknown;
}

interface ReactHarnessApi {
    ready: boolean;
    status: string;
    events: HarnessEvent[];
    error: unknown;
}

const SPLIT_SLOTS = { number: '#r-num', expiry: '#r-exp', cvc: '#r-cvc' };

/** Outgoing requests and messages seen by the merchant (top-frame) context. */
const topRequests = new WeakMap<Page, string[]>();

async function openReact(page: Page, query: string): Promise<void> {
    await page.addInitScript((origin) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const w = window as any;
        w.E2E_HOSTED_ORIGIN = origin;
        // Record every message the merchant window receives (PCI scan in C11-07).
        w.__e2eMessages = [];
        window.addEventListener('message', (e) => {
            try {
                w.__e2eMessages.push(JSON.stringify(e.data));
            } catch {
                w.__e2eMessages.push(String(e.data));
            }
        });
    }, HOSTED_ORIGIN);
    const requests: string[] = [];
    topRequests.set(page, requests);
    page.on('request', (req) => {
        if (req.frame() === page.mainFrame()) requests.push(`${req.url()}\n${req.postData() ?? ''}`);
    });
    await page.goto(`${HARNESS_ORIGIN}/harness/react.html?${query}`);
    await page.waitForFunction(
        () => (window as unknown as { __sunbayReactHarnessLoaded?: boolean }).__sunbayReactHarnessLoaded === true,
        undefined,
        { timeout: 15_000 }
    );
}

async function harnessState(page: Page): Promise<ReactHarnessApi> {
    return page.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const h = (window as any).__sunbayReactHarness;
        return { ready: h.ready, status: h.status, events: h.events, error: h.error };
    });
}

async function events(page: Page): Promise<HarnessEvent[]> {
    return (await harnessState(page)).events;
}

/**
 * Wait until the Provider is ready and every given Element reported elementReady. Fails as soon
 * as the harness reports a session / Provider error instead of waiting for the timeout.
 */
async function waitForElementsReady(page: Page, sources: string[]): Promise<void> {
    await page.waitForFunction(
        (want) => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const h = (window as any).__sunbayReactHarness;
            if (h.status === 'error') return true;
            const ready = new Set(
                (h.events as HarnessEvent[]).filter((e) => e.name === 'elementReady').map((e) => e.source)
            );
            return h.ready && want.every((x: string) => ready.has(x));
        },
        sources,
        { timeout: 30_000 }
    );
    const s = await harnessState(page);
    expect(s.status, `harness error: ${JSON.stringify(s.error)}`).toBe('ready');
}

async function fillCard(page: Page): Promise<void> {
    await fillCardAcrossIframes(page, SPLIT_SLOTS, SANDBOX_CARD_DEFAULT);
}

/** PCI scan over everything the merchant context can observe. */
async function assertNoCardInMerchantContext(page: Page, card: SandboxCard): Promise<void> {
    const dom = await page.evaluate(() => {
        const values = Array.from(document.querySelectorAll('input, textarea')).map(
            (el) => (el as HTMLInputElement).value
        );
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const w = window as any;
        return {
            html: document.documentElement.outerHTML,
            values,
            harness: JSON.stringify({
                events: w.__sunbayReactHarness.events,
                status: w.__sunbayReactHarness.status,
                error: w.__sunbayReactHarness.error,
            }),
            messages: (w.__e2eMessages as string[]).join('\n'),
        };
    });
    // The merchant page has no inputs of its own: card fields live in cross-origin iframes.
    expect(dom.values, 'merchant page must not contain any input value').toEqual([]);
    const yy = card.expiryYear.slice(2);
    const sources: Record<string, string> = {
        'merchant DOM': dom.html,
        'harness state': dom.harness,
        'window messages': dom.messages,
        'merchant network requests': (topRequests.get(page) ?? []).join('\n'),
    };
    for (const [label, haystack] of Object.entries(sources)) {
        expect(haystack, `card number in ${label}`).not.toContain(card.cardNumber);
        for (let i = 0; i + 8 <= card.cardNumber.length; i++) {
            expect(haystack, `PAN chunk in ${label}`).not.toContain(card.cardNumber.slice(i, i + 8));
        }
        expect(haystack, `CVV in ${label}`).not.toContain(`"${card.cvv}"`);
        expect(haystack, `CVV in ${label}`).not.toMatch(
            new RegExp(`(cvv|cvc|securityCode)[\\\\"'\\s]*[:=][\\\\"'\\s]*${card.cvv}`, 'i')
        );
        for (const exp of [`${card.expiryMonth}/${yy}`, `${card.expiryMonth} / ${yy}`, `${card.expiryMonth}/${card.expiryYear}`]) {
            expect(haystack, `expiry ${exp} in ${label}`).not.toContain(exp);
        }
    }
}

test.beforeEach(async () => {
    const health = await getHealth();
    test.skip(!health.hasCredentials, 'requires sandbox credentials (test-e2e/.env.local)');
});

test('C11-01 card element mounts and becomes ready @p0 @c11', async ({ page }) => {
    await openReact(page, 'layout=card');
    await waitForElementsReady(page, ['r-card']);
    expect(await slotIframeCount(page, '#r-card')).toBe(1);
    await expect(slotFrame(page, '#r-card').locator('input').first()).toBeVisible({ timeout: 15_000 });
    const errors = (await events(page)).filter((e) => e.name === 'loadError' || e.name === 'error');
    expect(errors).toEqual([]);
});

test('C11-02 split fields mount @p1 @c11', async ({ page }) => {
    await openReact(page, 'layout=split');
    await waitForElementsReady(page, ['r-num', 'r-exp', 'r-cvc']);
    for (const slot of Object.values(SPLIT_SLOTS)) {
        expect(await slotIframeCount(page, slot), slot).toBe(1);
        await expect(slotFrame(page, slot).locator('input').first()).toBeVisible({ timeout: 15_000 });
    }
});

test('C11-03 address element mounts per mode @p1 @c11', async ({ page }) => {
    await openReact(page, 'layout=address');
    await waitForElementsReady(page, ['r-bill', 'r-ship']);
    expect(await slotIframeCount(page, '#r-bill')).toBe(1);
    expect(await slotIframeCount(page, '#r-ship')).toBe(1);
    const src = async (slot: string) => page.locator(`${slot} iframe`).first().getAttribute('src');
    // Each mode loads its own hosted page (billing vs shipping must differ).
    expect(await src('#r-bill')).not.toBe(await src('#r-ship'));
});

test('C11-04 expressCheckout mounts @p1 @c11', async ({ page }) => {
    await openReact(page, 'layout=express');
    // ENVIRONMENT: Apple Pay / Google Pay are normally unavailable in headless Chromium, so the
    // hosted runtime may report no wallet. Assert what is verifiable: the iframe is mounted and
    // elementReady fired; availability is reported when the runtime emits it.
    await waitForElementsReady(page, ['r-express']);
    expect(await slotIframeCount(page, '#r-express')).toBe(1);
    const availability = (await events(page)).filter((e) => e.name === 'expressAvailabilityChange');
    for (const a of availability) {
        const w = a.payload as { applePay?: unknown; googlePay?: unknown };
        expect(typeof w.applePay).toBe('boolean');
        expect(typeof w.googlePay).toBe('boolean');
    }
});

test('C11-05 appearance change updates iframes without remount @p1 @c11', async ({ page }) => {
    await openReact(page, 'layout=card');
    await waitForElementsReady(page, ['r-card']);
    const iframe = page.locator('#r-card iframe').first();
    await iframe.evaluate((el) => el.setAttribute('data-e2e-marker', 'same-node'));
    const readyBefore = (await events(page)).filter((e) => e.name === 'elementReady').length;

    await page.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any).__sunbayReactHarness.setAppearance({ colorScheme: 'dark' });
    });
    const html = slotFrame(page, '#r-card').locator('html');
    await expect
        .poll(async () => ((await html.getAttribute('class')) ?? '').split(/\s+/).includes('dark'), {
            timeout: 20_000,
        })
        .toBe(true);

    // Same iframe node, still exactly one, and no second elementReady (no remount).
    expect(await page.locator('#r-card iframe[data-e2e-marker="same-node"]').count()).toBe(1);
    expect(await slotIframeCount(page, '#r-card')).toBe(1);
    expect((await events(page)).filter((e) => e.name === 'elementReady').length).toBe(readyBefore);
});

test('C11-06 useConfirm succeeds with the Dev test card @p0 @c11', async ({ page }) => {
    test.setTimeout(150_000);
    await openReact(page, 'layout=split');
    await waitForElementsReady(page, ['r-num', 'r-exp', 'r-cvc']);
    await fillCard(page);

    const result = await page.evaluate(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        () => (window as any).__sunbayReactHarness.confirm() as Promise<{ ok: boolean; outcome?: { status: string }; error?: unknown }>
    );
    expect(result.ok, JSON.stringify(result)).toBe(true);
    let status = result.outcome?.status;
    if (status === 'pending') {
        // Watchdog fired: the sandbox must still reach a terminal paymentResult.
        await expect
            .poll(
                async () => {
                    const hit = (await events(page)).filter((e) => e.name === 'paymentResult').pop();
                    const s = (hit?.payload as { outcome?: { status?: string } } | undefined)?.outcome?.status;
                    return s && s !== 'pending' ? s : undefined;
                },
                { timeout: 60_000 }
            )
            .toBeDefined();
        const hit = (await events(page)).filter((e) => e.name === 'paymentResult').pop();
        status = (hit?.payload as { outcome?: { status?: string } }).outcome?.status;
    }
    expect(status, JSON.stringify(result)).toBe('succeeded');
    expect((await events(page)).some((e) => e.name === 'paymentResult')).toBe(true);
    await assertNoCardInMerchantContext(page, SANDBOX_CARD_DEFAULT);
});

test('C11-07 PCI: no card value in the merchant page DOM or messages @p0 @c11', async ({ page }) => {
    test.setTimeout(120_000);
    await openReact(page, 'layout=split');
    await waitForElementsReady(page, ['r-num', 'r-exp', 'r-cvc']);
    await fillCard(page);
    // The change events must have flowed (complete, no value) before the scan.
    await expect
        .poll(async () => (await events(page)).some((e) => e.name === 'change' && e.source === 'r-num'), {
            timeout: 15_000,
        })
        .toBe(true);
    await assertNoCardInMerchantContext(page, SANDBOX_CARD_DEFAULT);
    // Also after a confirm attempt (outcome ignored here; C11-06 asserts success).
    await page.evaluate(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        () => (window as any).__sunbayReactHarness.confirm()
    );
    await assertNoCardInMerchantContext(page, SANDBOX_CARD_DEFAULT);
});

test('C11-08 Strict Mode renders exactly one main iframe and no leaks @p0 @c11', async ({ page }) => {
    await openReact(page, 'layout=card&strict=1');
    await waitForElementsReady(page, ['r-card']);
    // Let any stray double-mount settle, then count every iframe on the page.
    await page.waitForTimeout(1_500);
    expect(await slotIframeCount(page, '#r-card')).toBe(1);
    expect(await page.locator('iframe').count(), 'no extra iframes anywhere').toBe(1);

    // Unmounting the tree must destroy the checkout and remove every iframe (no leak).
    await page.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any).__sunbayReactHarness.unmount();
    });
    await expect.poll(() => page.locator('iframe').count(), { timeout: 10_000 }).toBe(0);
    const errors = (await events(page)).filter((e) => e.name === 'loadError' || e.name === 'error');
    expect(errors).toEqual([]);
});
