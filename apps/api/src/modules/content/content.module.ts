import { Module } from '@nestjs/common';
import { DiscountsModule } from '../discounts/discounts.module.js';
import { MediaModule } from '../media/media.module.js';
import { ContentMediaController } from './content-media.controller.js';
import { PagesController } from './pages.controller.js';
import { PagesService } from './pages.service.js';
import { PublicContentController } from './public-content.controller.js';
import { PublicHomeService } from './public-home.service.js';
import { SectionsController } from './sections.controller.js';
import { SectionsService } from './sections.service.js';

/** Store content under /api/content: static pages and homepage sections (content.*). */
@Module({
  imports: [MediaModule, DiscountsModule],
  controllers: [PagesController, SectionsController, ContentMediaController, PublicContentController],
  providers: [PagesService, SectionsService, PublicHomeService],
  exports: [PagesService, SectionsService, PublicHomeService],
})
export class ContentModule {}
