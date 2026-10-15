import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsString } from 'class-validator';

export class NodeIndexMapDto {
  @ApiProperty()
  @IsNumber()
  thinInstanceIndex!: number;

  @ApiProperty()
  @IsString()
  stableIndex!: string;
}
