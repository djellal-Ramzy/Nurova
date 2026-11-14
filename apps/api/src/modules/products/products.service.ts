import { Injectable } from '@nestjs/common';
import type { ProductResponse } from '@nuvora/contracts';
import { PrismaService } from '../../database/prisma.service.js';

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<ProductResponse[]> {
    const products = await this.prisma.product.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        createdAt: true,
      },
    });

    return products.map((product) => ({
      ...product,
      createdAt: new Date(product.createdAt).toISOString(),
    }));
  }

  async create(payload: { name: string; slug: string; description?: string }): Promise<ProductResponse> {
    const product = await this.prisma.product.create({
      data: payload,
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        createdAt: true,
      },
    });

    return {
      ...product,
      createdAt: new Date(product.createdAt).toISOString(),
    };
  }
}
