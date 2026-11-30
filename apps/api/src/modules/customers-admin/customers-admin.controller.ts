import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import {
  CUSTOMER_NOTE_MAX_LENGTH,
  CUSTOMER_SEGMENTS,
  CUSTOMER_SORTS,
  type AddCustomerNoteRequest,
  type AdminCustomerOrdersPage,
  type CustomerDetail,
  type CustomerNoteView,
  type CustomerListPage,
  type CustomerListQuery,
  type CustomerSegment,
  type CustomerSort,
} from '@nuvora/contracts';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import {
  CurrentUser,
  RequestMeta,
  RequirePermissions,
  type RequestMetadata,
} from '../../common/auth/decorators.js';
import { CustomersAdminService } from './customers-admin.service.js';

const QUERY_MAX_LENGTH = 100;
/** Room for surrounding spaces: the service trims, then checks the real length. */
const NOTE_WHITESPACE_ALLOWANCE = 200;

class CustomerListQueryDto implements CustomerListQuery {
  @ApiPropertyOptional({
    description: 'Name, or phone in any format (also its leading digits).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(QUERY_MAX_LENGTH)
  q?: string;

  @ApiPropertyOptional({ enum: CUSTOMER_SEGMENTS })
  @IsOptional()
  @IsIn(CUSTOMER_SEGMENTS)
  segment?: CustomerSegment;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  wilayaId?: number;

  @ApiPropertyOptional({ enum: CUSTOMER_SORTS })
  @IsOptional()
  @IsIn(CUSTOMER_SORTS)
  sort?: CustomerSort;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}

class AddCustomerNoteDto implements AddCustomerNoteRequest {
  @ApiProperty({ maxLength: CUSTOMER_NOTE_MAX_LENGTH })
  @IsString()
  @MaxLength(CUSTOMER_NOTE_MAX_LENGTH + NOTE_WHITESPACE_ALLOWANCE)
  body!: string;
}

class PageQueryDto {
  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}

/** Back-office customers (customers.read; notes customers.write). */
@ApiTags('customers (staff)')
@ApiBearerAuth()
@Controller('customers')
export class CustomersAdminController {
  constructor(private readonly customers: CustomersAdminService) {}

  @Get()
  @RequirePermissions('customers.read')
  async list(@Query() query: CustomerListQueryDto): Promise<CustomerListPage> {
    return this.customers.list(query);
  }

  @Get(':id')
  @RequirePermissions('customers.read')
  async detail(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CustomerDetail> {
    return this.customers.detail(id);
  }

  @Get(':id/orders')
  @RequirePermissions('customers.read')
  async orders(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PageQueryDto,
  ): Promise<AdminCustomerOrdersPage> {
    return this.customers.orders(id, query.page);
  }

  @Post(':id/notes')
  @RequirePermissions('customers.write')
  async addNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: AddCustomerNoteDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<CustomerNoteView> {
    return this.customers.addNote(id, input.body, {
      id: user.id,
      ipAddress: meta.ipAddress,
    });
  }
}
