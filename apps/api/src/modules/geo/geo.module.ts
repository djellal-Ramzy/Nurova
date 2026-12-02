import { Module } from '@nestjs/common';
import { GeoController } from './geo.controller.js';

/** Reference lists of Algerian wilayas and communes. */
@Module({ controllers: [GeoController] })
export class GeoModule {}
