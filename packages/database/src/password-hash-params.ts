/**
 * Argon2id parameters shared by the API and the seed (OWASP Password Storage
 * Cheat Sheet baseline: 19 MiB memory, 2 iterations, 1 lane). Raising them is
 * safe: the API rehashes stored passwords on the next successful login.
 */
const ARGON2ID = 2;
const MEMORY_COST_KIB = 19_456;
const TIME_COST = 2;
const PARALLELISM = 1;

export const ARGON2ID_PARAMS = {
  algorithm: ARGON2ID,
  memoryCost: MEMORY_COST_KIB,
  timeCost: TIME_COST,
  parallelism: PARALLELISM,
} as const;
