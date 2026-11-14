import { DocumentBuilder } from '@nestjs/swagger';

export const swaggerConfig = new DocumentBuilder()
  .setTitle('NUVORA API')
  .setDescription('REST API for the NUVORA single-store e-commerce platform.')
  .setVersion('1.0')
  .addServer('http://localhost:3001', 'Local development')
  .addBearerAuth()
  .build();
