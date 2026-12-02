// Fail fast when the require() hook that pins React did not run (see vitest.config.ts).
if (!(globalThis as { __REACT_RESOLVE_HOOK__?: boolean }).__REACT_RESOLVE_HOOK__) {
    throw new Error(
        'test/support/react-resolve.cjs was not preloaded. It needs pool: "forks" with execArgv --require; ' +
            'without it two React copies can load and the version matrix is not valid.',
    );
}

// Tell React that tests run inside an act() environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
