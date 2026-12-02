import { Module } from '@nestjs/common';
import { PagesController } from './pages.controller.js';
import { PagesService } from './pages.service.js';
import { PublicContentController } from './public-content.controller.js';

/** Store content under /api/content: static pages now, homepage sections next (content.*). */
@Module({
  controllers: [PagesController, PublicContentController],
  providers: [PagesService],
  exports: [PagesService],
})
export class ContentModule {}
