'use client';

import { useSyncExternalStore } from 'react';
import { customerSessionStore, type CustomerSessionState } from './session/customer-session-store';

export const useCustomerSession = (): CustomerSessionState =>
  useSyncExternalStore(customerSessionStore.subscribe, customerSessionStore.getSnapshot, customerSessionStore.getServerSnapshot);
