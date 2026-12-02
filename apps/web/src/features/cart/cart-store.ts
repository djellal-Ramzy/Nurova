'use client';

import type { CartView } from '@nuvora/contracts';
import { useSyncExternalStore } from 'react';

type Listener = () => void;

let cart: CartView | null = null;
const listeners = new Set<Listener>();

/** The last cart the API returned, shared by the mini-cart, the cart page and "add to cart". */
export const setCart = (next: CartView): void => {
  cart = next;
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useCart = (): CartView | null =>
  useSyncExternalStore(
    subscribe,
    () => cart,
    () => null,
  );
