import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { CUSTOMER_SEGMENTS, CUSTOMER_SORTS, type CustomerListPage, type CustomerListQuery, type CustomerSegment, type CustomerSort } from '@nuvora/contracts';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { RequirePermissions } from '../../common/auth/decorators.js';
import { CustomersAdminService } from './customers-admin.service.js';

const QUERY_MAX_LENGTH = 100;

class CustomerListQueryDto implements CustomerListQuery {
  @ApiPropertyOptional({ description: 'Name, or phone in any format (also its leading digits).' })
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
}
