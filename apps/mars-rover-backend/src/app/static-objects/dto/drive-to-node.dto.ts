import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';

export class DriveToNodeDto {
  @ApiProperty()
  @IsString()
  targetNodeId!: string;
}
