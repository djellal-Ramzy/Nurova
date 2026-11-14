import { apiClient } from '@/lib/api/client';

export type ProductSummary = {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
};

export async function fetchProducts(): Promise<ProductSummary[]> {
  const response = await apiClient.get<ProductSummary[]>('/api/products');
  return response.data;
}
