import { ConflictException } from '@nestjs/common';
import { Prisma } from '@nuvora/database';

const UNIQUE_VIOLATION = 'P2002';

export const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION;

/** Runs `work`; a unique-index violation becomes a 409 with `code`, anything else propagates. */
export const conflictOnDuplicate = async <T>(work: () => Promise<T>, code: string, message: string): Promise<T> => {
  try {
    return await work();
  } catch (error: unknown) {
    if (isUniqueViolation(error)) throw new ConflictException({ message, code }, { cause: error });
    throw error;
  }
};
