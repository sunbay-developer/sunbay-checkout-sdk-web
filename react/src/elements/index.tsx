import type { ComponentType } from 'react';
import type {
    AddressElementOptions,
    CardElementOptions,
    CardFieldElementOptions,
    CheckoutElement,
    ElementType,
    ExpressCheckoutCallbackOptions,
} from '@sunbay/checkout-sdk-js';
import type { ForwardRefExoticComponent, RefAttributes } from 'react';
import { createElementComponent } from './createElementComponent';
import type { ElementProps } from './createElementComponent';

type Without<T, K extends string> = Omit<T, K>;
type Component<P> = ForwardRefExoticComponent<P & RefAttributes<CheckoutElement>>;

export type CardElementProps = Without<ElementProps<CardElementOptions>, 'onAvailabilityChange'>;
export type CardNumberElementProps = Without<ElementProps<CardFieldElementOptions>, 'onAvailabilityChange'>;
export type CardExpiryElementProps = CardNumberElementProps;
export type CardCvcElementProps = CardNumberElementProps;
export type AddressElementProps = Without<ElementProps<AddressElementOptions>, 'onAvailabilityChange' | 'options'> & {
    options: AddressElementOptions;
};
export type ExpressCheckoutElementProps = ElementProps<ExpressCheckoutCallbackOptions>;

export const CardElement = createElementComponent('card', 'CardElement') as unknown as Component<CardElementProps>;
export const CardNumberElement = createElementComponent('cardNumber', 'CardNumberElement') as unknown as Component<CardNumberElementProps>;
export const CardExpiryElement = createElementComponent('cardExpiry', 'CardExpiryElement') as unknown as Component<CardExpiryElementProps>;
export const CardCvcElement = createElementComponent('cardCvc', 'CardCvcElement') as unknown as Component<CardCvcElementProps>;
export const AddressElement = createElementComponent('address', 'AddressElement') as unknown as Component<AddressElementProps>;
export const ExpressCheckoutElement = createElementComponent('expressCheckout', 'ExpressCheckoutElement') as unknown as Component<ExpressCheckoutElementProps>;

/** Consistency-test registry (internal; not exported from the package entry). */
export const ELEMENT_COMPONENTS: Record<ElementType, ComponentType<any>> = {
    card: CardElement,
    cardNumber: CardNumberElement,
    cardExpiry: CardExpiryElement,
    cardCvc: CardCvcElement,
    address: AddressElement,
    expressCheckout: ExpressCheckoutElement,
};
