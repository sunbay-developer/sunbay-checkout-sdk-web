import { buildReactHarness } from '../harness/build-react.mjs';

/**
 * Bundle the React harness (harness/react.mjs) before every Playwright run, so a reused server
 * never serves a stale or missing bundle. A build failure fails the whole run.
 */
export default async function globalSetup(): Promise<void> {
    try {
        await buildReactHarness();
    } catch (err) {
        throw new Error(
            `React harness build failed: ${(err as Error).message}\n` +
                'Build the packages first with `pnpm run build` at the repo root.'
        );
    }
}
