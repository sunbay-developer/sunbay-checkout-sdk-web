import { describe, expect, it } from 'vitest';
import { structuralEqual } from '../src/internal/structuralEqual';

describe('structuralEqual', () => {
    it('compares plain objects and arrays recursively', () => {
        expect(structuralEqual({ a: { b: [1, 2] } }, { a: { b: [1, 2] } })).toBe(true);
        expect(structuralEqual({ a: { b: [1, 2] } }, { a: { b: [1, 3] } })).toBe(false);
        expect(structuralEqual([1], [1, 2])).toBe(false);
        expect(structuralEqual({ a: 1 }, { b: 1 })).toBe(false);
        expect(structuralEqual([], {})).toBe(false);
    });

    it('treats null-prototype objects as plain objects', () => {
        const a = Object.assign(Object.create(null), { x: 1 });
        const b = Object.assign(Object.create(null), { x: 1 });
        expect(structuralEqual(a, b)).toBe(true);
        expect(structuralEqual(a, { x: 1 })).toBe(true);
    });

    it('compares other objects by identity', () => {
        expect(structuralEqual(new Date(1), new Date(1))).toBe(false);
        const d = new Date(1);
        expect(structuralEqual(d, d)).toBe(true);
        class Box {
            constructor(public v: number) {}
        }
        expect(structuralEqual(new Box(1), new Box(1))).toBe(false);
        expect(structuralEqual(new Map(), new Map())).toBe(false);
    });
});
