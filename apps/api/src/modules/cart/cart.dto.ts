import { ApiProperty } from '@nestjs/swagger';
import { MAX_CART_LINE_QUANTITY } from '@nuvora/contracts';
import { IsInt, IsUUID, Max, Min } from 'class-validator';

export class AddCartItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  variantId: string;

  @ApiProperty({ minimum: 1, maximum: MAX_CART_LINE_QUANTITY })
  @IsInt()
  @Min(1)
  @Max(MAX_CART_LINE_QUANTITY)
  quantity: number;
}

export class SetCartItemQuantityDto {
  @ApiProperty({ minimum: 1, maximum: MAX_CART_LINE_QUANTITY })
  @IsInt()
  @Min(1)
  @Max(MAX_CART_LINE_QUANTITY)
  quantity: number;
}
