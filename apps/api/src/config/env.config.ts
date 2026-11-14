import { plainToInstance } from 'class-transformer';
import { IsEnum, IsNumber, IsString, validateSync } from 'class-validator';

export enum NodeEnv {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @IsNumber()
  API_PORT = 3001;

  @IsString()
  DATABASE_URL!: string;

  @IsString()
  NEXT_PUBLIC_API_URL = 'http://localhost:3001';

  @IsString()
  JWT_ACCESS_SECRET!: string;

  @IsString()
  JWT_REFRESH_SECRET!: string;

  @IsString()
  REDIS_URL = 'redis://localhost:6379';
}

export const validateEnvironment = (config: Record<string, unknown>) => {
  const validatedConfig = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });

  const errors = validateSync(validatedConfig, {
    skipMissingProperties: false,
  });

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration: ${errors.map((error) => error.toString()).join(', ')}`);
  }

  return validatedConfig;
};

export const appConfiguration = () => ({
  nodeEnv: process.env.NODE_ENV ?? NodeEnv.Development,
  port: Number(process.env.API_PORT ?? 3001),
  databaseUrl: process.env.DATABASE_URL,
  frontendUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET,
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET,
});
