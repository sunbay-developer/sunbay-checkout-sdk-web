/**
 * Structural equality for option values (locale strings, appearance, address objects, and the
 * `hide` / `order` arrays of `paymentMethods`).
 *
 * Plain objects and arrays are compared recursively by their own enumerable keys, so an inline
 * literal re-created on every render compares equal to the previous one when the values match.
 * Anything else is compared with `Object.is`.
 */
export function shallowEqual(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) {
        return true;
    }
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
        return false;
    }
    const aIsArray = Array.isArray(a);
    if (aIsArray !== Array.isArray(b)) {
        return false;
    }
    if (aIsArray) {
        const x = a as unknown[];
        const y = b as unknown[];
        return x.length === y.length && x.every((item, i) => shallowEqual(item, y[i]));
    }
    const x = a as Record<string, unknown>;
    const y = b as Record<string, unknown>;
    const keys = Object.keys(x);
    if (keys.length !== Object.keys(y).length) {
        return false;
    }
    return keys.every(
        (k) => Object.prototype.hasOwnProperty.call(y, k) && shallowEqual(x[k], y[k]),
    );
}
