import { Body, ConflictException, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AdminOrderDetail, AdminOrderListPage } from '@nuvora/contracts';
import type { Response } from 'express';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { CurrentUser, RequestMeta, RequirePermissions, type RequestMetadata } from '../../common/auth/decorators.js';
import { OrderEditService } from './order-edit.service.js';
import { OrderTransitionService } from './order-transition.service.js';
import { EditOrderDto, OrderFiltersDto, OrderListQueryDto, TransitionOrderDto } from './orders-admin.dto.js';
import { OrdersAdminService, type Staff } from './orders-admin.service.js';

const staffOf = (user: AuthenticatedUser, meta: RequestMetadata): Staff => ({ id: user.id, permissions: user.permissions, ipAddress: meta.ipAddress });

/**
 * Back-office orders (spec §16). Reading needs orders.read; edits
 * orders.write; export orders.export. A transition needs the permission
 * of its rule (state machine), checked by OrderTransitionService: 403 when
 * the role lacks it, 409 when the status does not allow it.
 */
@ApiTags('orders (staff)')
@ApiBearerAuth()
@Controller('orders')
export class OrdersAdminController {
  constructor(
    private readonly orders: OrdersAdminService,
    private readonly edits: OrderEditService,
    private readonly transitions: OrderTransitionService,
  ) {}

  @Get()
  @RequirePermissions('orders.read')
  async list(@Query() query: OrderListQueryDto): Promise<AdminOrderListPage> {
    return this.orders.list(query);
  }

  /** CSV (UTF-8 with BOM). Audited with the filters and the row count. */
  @Post('export')
  @RequirePermissions('orders.export')
  @HttpCode(HttpStatus.OK)
  async export(@Body() filters: OrderFiltersDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata, @Res({ passthrough: true }) response: Response): Promise<string> {
    const result = await this.orders.export(filters, staffOf(user, meta));
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="orders-${new Date().toISOString().slice(0, 'YYYY-MM-DD'.length)}.csv"`);
    response.setHeader('X-Export-Rows', String(result.rows));
    response.setHeader('X-Export-Truncated', String(result.truncated));
    return result.csv;
  }

  @Get(':id')
  @RequirePermissions('orders.read')
  async detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<AdminOrderDetail> {
    return this.orders.detail(id, staffOf(user, meta));
  }

  @Post(':id/transitions')
  @RequirePermissions('orders.read')
  @HttpCode(HttpStatus.OK)
  async transition(@Param('id', ParseUUIDPipe) id: string, @Body() input: TransitionOrderDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<AdminOrderDetail> {
    const staff = staffOf(user, meta);
    if (input.action === 'mark_returned') {
      throw new ConflictException({ message: 'Record the return instead: the goods are inspected and approved before going back into stock', code: 'use_returns' });
    }
    await this.transitions.apply({
      orderId: id,
      action: input.action,
      actor: { type: 'staff', user: { id: user.id, permissions: user.permissions }, ipAddress: meta.ipAddress },
      expectedVersion: input.expectedVersion,
      reasonCode: input.reasonCode,
      comment: input.comment,
      ...(input.action === 'confirm' ? { confirmationMethod: 'staff_call' as const } : {}),
    });
    return this.orders.detail(id, staff);
  }

  @Patch(':id')
  @RequirePermissions('orders.write')
  async edit(@Param('id', ParseUUIDPipe) id: string, @Body() input: EditOrderDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<AdminOrderDetail> {
    const staff = staffOf(user, meta);
    await this.edits.edit(id, input, staff);
    return this.orders.detail(id, staff);
  }
}
