import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';

export class CreateStaticObjectsDto {
  @ApiProperty()
  @IsString()
  name: string;
}
