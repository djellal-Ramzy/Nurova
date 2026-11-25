import { BadRequestException, Controller, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthRateLimited, Public } from '../../common/auth/decorators.js';
import { CustomerAccountService } from './customer-account.service.js';
import { UnsubscribeQuery } from './dto/customer-account.dto.js';
import { UnsubscribeTokensService } from './unsubscribe-tokens.service.js';

/**
 * One-click unsubscribe from marketing e-mail. POST, never GET: mail
 * scanners open GET links on their own, and RFC 8058 one-click uses POST.
 */
@ApiTags('customer')
@Controller('customer/unsubscribe')
export class UnsubscribeController {
  constructor(
    private readonly tokens: UnsubscribeTokensService,
    private readonly account: CustomerAccountService,
  ) {}

  @Post()
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Withdraw marketing e-mail consent with the link from an e-mail' })
  async unsubscribe(@Query() query: UnsubscribeQuery): Promise<{ status: 'unsubscribed' }> {
    const accountId = this.tokens.verify(query.token);
    if (!accountId) throw new BadRequestException({ message: 'This link is invalid.', code: 'invalid_unsubscribe_link' });
    await this.account.setMarketingConsent(accountId, false, 'unsubscribe_link');
    return { status: 'unsubscribed' };
  }
}
