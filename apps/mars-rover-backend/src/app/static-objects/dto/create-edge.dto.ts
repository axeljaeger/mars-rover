import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';

export class CreateEdgeDto {
  @ApiProperty()
  @IsString()
  from!: string;

  @ApiProperty()
  @IsString()
  to!: string;
}
