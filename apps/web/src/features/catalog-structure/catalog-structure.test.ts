import type { CategoryNode, PermissionKey } from '@nuvora/contracts';
import { describe, expect, test } from 'vitest';
import { PLANNED_MODULE_KEYS } from '@/config/capabilities';
import { LIVE_NAV } from '@/features/admin/navigation';
import { hasPermission } from '@/features/auth/use-session';
import { toAttributePayload, type AttributeForm } from './attribute-form';
import { flattenTree, moveTargets } from './tree';

const node = (id: string, children: CategoryNode[] = []): CategoryNode => ({
  id,
  parentId: null,
  path: `/${id}`,
  position: 0,
  isActive: true,
  imageUrl: null,
  translations: { ar: { name: id, slug: id, description: null, seoTitle: null, seoDescription: null } },
  productCount: 0,
  children,
});

const TREE = [node('clothes', [node('men', [node('shirts')]), node('women')]), node('shoes')];

const FORM: AttributeForm = {
  code: 'material',
  kind: 'select',
  unit: '',
  filterable: true,
  labelAr: 'الخامة',
  labelFr: '',
  labelEn: 'Material',
  options: [
    { code: 'cotton', labelAr: 'قطن', labelFr: 'Coton', labelEn: '' },
    { code: '', labelAr: '', labelFr: '', labelEn: '' },
  ],
};

const visibleKeys = (permissions: readonly PermissionKey[]): string[] =>
  LIVE_NAV.filter((item) => hasPermission({ permissions: [...permissions] }, ...item.permissions)).map((item) => item.key);

describe('category tree', () => {
  test('flattens in tree order with depths', () => {
    expect(flattenTree(TREE).map(({ node: entry, depth }) => `${depth}:${entry.id}`)).toEqual(['0:clothes', '1:men', '2:shirts', '1:women', '0:shoes']);
  });

  test('a category can move anywhere except under itself or its descendants', () => {
    expect(moveTargets(TREE, 'men').map((entry) => entry.node.id)).toEqual(['clothes', 'women', 'shoes']);
    expect(moveTargets(TREE, 'shoes').map((entry) => entry.node.id)).toEqual(['clothes', 'men', 'shirts', 'women']);
  });
});

describe('attribute form', () => {
  test('a list attribute sends its filled options and empty labels as null', () => {
    expect(toAttributePayload(FORM)).toEqual({
      code: 'material',
      kind: 'select',
      unit: null,
      filterable: true,
      labelAr: 'الخامة',
      labelFr: null,
      labelEn: 'Material',
      options: [{ code: 'cotton', labelAr: 'قطن', labelFr: 'Coton', labelEn: null }],
    });
  });

  test('other kinds send no options', () => {
    expect(toAttributePayload({ ...FORM, kind: 'number', unit: 'cm' })).not.toHaveProperty('options');
    expect(toAttributePayload({ ...FORM, kind: 'number', unit: 'cm' }).unit).toBe('cm');
  });
});

describe('menu', () => {
  test('categories and attributes are live for products.read', () => {
    expect(visibleKeys(['products.read'])).toEqual(expect.arrayContaining(['categories', 'attributes']));
    expect(PLANNED_MODULE_KEYS).not.toContain('categories');
    expect(PLANNED_MODULE_KEYS).not.toContain('inventory');
  });
});
