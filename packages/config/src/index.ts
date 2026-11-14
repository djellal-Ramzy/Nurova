export const monorepoConfig = {
  projectName: 'NUVORA',
  app: {
    apiPort: Number(process.env.API_PORT ?? 3001),
    nextPublicApiUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001',
  },
};

export const commonTsConfig = {
  strict: true,
  noUncheckedIndexedAccess: true,
  noImplicitOverride: true,
  exactOptionalPropertyTypes: true,
};
