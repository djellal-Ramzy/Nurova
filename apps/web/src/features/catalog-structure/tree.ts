import type { CategoryNode } from '@nuvora/contracts';

export type FlatCategory = { node: CategoryNode; depth: number };

/** Every category with its depth, parents before their children. */
export const flattenTree = (nodes: readonly CategoryNode[], depth = 0): FlatCategory[] =>
  nodes.flatMap((node) => [{ node, depth }, ...flattenTree(node.children, depth + 1)]);

/** Where `id` may move: anywhere but itself and its own sub-categories (the API refuses cycles too). */
export const moveTargets = (nodes: readonly CategoryNode[], id: string): FlatCategory[] => {
  const skip = (list: readonly CategoryNode[]): CategoryNode[] => list.filter((node) => node.id !== id).map((node) => ({ ...node, children: skip(node.children) }));
  return flattenTree(skip(nodes));
};
