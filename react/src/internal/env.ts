declare const process: { env: { NODE_ENV?: string } } | undefined;

/**
 * Development-mode flag, evaluated once at module load. The exact expression below is what
 * bundlers replace statically (`process.env.NODE_ENV`), so production builds drop every
 * `if (isDevelopment)` branch together with its warning strings.
 *
 * It is a constant on purpose: bundlers do not inline a function such as `isDevelopment()`, so
 * its call sites would keep the dev-only strings in production bundles. Do not rewrite the
 * expression with optional chaining: `process?.env?.NODE_ENV` is not replaced.
 */
export const isDevelopment: boolean =
    typeof process !== 'undefined' && process.env.NODE_ENV !== 'production';
