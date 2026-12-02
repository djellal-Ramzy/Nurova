import { BadRequestException, ConflictException } from '@nestjs/common';
import type { MatrixRowDto, OptionInputDto } from './variants.dto.js';

/** A matrix row with its value refs put in option order. */
export type PlannedRow = { row: MatrixRowDto; index: number; refs: string[] };

const badRequest = (code: string, message: string): BadRequestException => new BadRequestException({ message, code });

const duplicates = (values: readonly string[]): string[] => values.filter((value, index) => values.indexOf(value) !== index);

/**
 * Checks a matrix request before anything is written: unique option names,
 * values and refs; one value per option in every combination; no repeated
 * combination, SKU or variant. Without options there is exactly one row:
 * the default variant.
 */
export const planMatrix = (options: readonly OptionInputDto[], rows: readonly MatrixRowDto[]): PlannedRow[] => {
  if (rows.length === 0) throw badRequest('no_variants', 'A product needs at least one variant');
  if (duplicates(options.map((option) => option.name)).length > 0) throw badRequest('duplicate_option', 'Two options have the same name');
  if (options.some((option) => option.values.length === 0)) throw badRequest('option_without_values', 'Every option needs a value');
  if (options.some((option) => duplicates(option.values.map((value) => value.value)).length > 0)) {
    throw badRequest('duplicate_value', 'An option lists the same value twice');
  }
  const refs = options.flatMap((option) => option.values.map((value) => value.ref));
  if (duplicates(refs).length > 0) throw badRequest('duplicate_value_ref', 'Two values share a reference');
  if (options.length === 0 && (rows.length !== 1 || rows[0].combination.length > 0)) {
    throw badRequest('default_variant_only', 'Without options a product has exactly one variant');
  }
  const optionOfRef = new Map(options.flatMap((option, optionIndex) => option.values.map((value) => [value.ref, optionIndex] as const)));

  const planned = rows.map((row, index): PlannedRow => {
    const optionIndexes = row.combination.map((ref) => optionOfRef.get(ref));
    const isValid =
      row.combination.length === options.length &&
      optionIndexes.every((optionIndex) => optionIndex !== undefined) &&
      new Set(optionIndexes).size === options.length;
    if (!isValid) throw badRequest('invalid_combination', `Row ${index + 1} needs exactly one value of each option`);
    const ordered = row.combination.toSorted((a, b) => (optionOfRef.get(a) ?? 0) - (optionOfRef.get(b) ?? 0));
    return { row, index, refs: ordered };
  });

  if (duplicates(planned.map((entry) => entry.refs.join('|'))).length > 0) {
    throw new ConflictException({ message: 'The same combination appears twice', code: 'duplicate_combination' });
  }
  const skus = duplicates(rows.map((row) => row.sku));
  if (skus.length > 0) throw new ConflictException({ message: 'A SKU is used twice', code: 'sku_taken', skus });
  const ids = rows.flatMap((row) => (row.id ? [row.id] : []));
  if (duplicates(ids).length > 0) throw badRequest('duplicate_variant', 'A variant appears in two rows');
  return planned;
};
