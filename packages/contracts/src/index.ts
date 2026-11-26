export type ApiHealthResponse = {
  ok: boolean;
  name: string;
  timestamp: string;
};

export type CreateProductRequest = {
  name: string;
  slug: string;
  description?: string;
};

export type ProductResponse = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  createdAt: string;
};

export * from './access-control.js';
export * from './auth.js';
export * from './customer.js';
export * from './inventory.js';
export * from './catalog-admin.js';
