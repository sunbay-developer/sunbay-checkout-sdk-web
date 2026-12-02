import { describe, expect, it } from 'vitest';
import * as js from '@sunbay/checkout-sdk-js';
import * as react from '../src';
import { ELEMENT_COMPONENTS } from '../src/elements';
import { UPDATABLE_OPTION_KEYS } from '../src/elements/updatableOptions';
import { ELEMENT_TYPES, INSTANCE_EVENTS } from '../src/internal/parity';

describe('parity with js', () => {
    it('has one component per ElementType', () => {
        expect(Object.keys(ELEMENT_COMPONENTS).sort()).toEqual(Object.keys(ELEMENT_TYPES).sort());
    });

    it('classifies updatable option keys for every ElementType', () => {
        expect(Object.keys(UPDATABLE_OPTION_KEYS).sort()).toEqual(Object.keys(ELEMENT_TYPES).sort());
    });

    it('re-exports ErrorCode and WARNING_CODES identical to js', () => {
        expect(react.ErrorCode).toEqual(js.ErrorCode);
        expect(react.WARNING_CODES).toEqual(js.WARNING_CODES);
    });

    it('lists known instance events', () => {
        expect(Object.keys(INSTANCE_EVENTS).sort()).toEqual([
            'error',
            'expressAvailabilityChange',
            'paymentResult',
            'paymentStateChange',
            'warning',
        ]);
    });
});
