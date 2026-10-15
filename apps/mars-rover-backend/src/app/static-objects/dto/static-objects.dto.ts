import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsMongoId, IsArray, IsNumber, IsBoolean } from 'class-validator';

export class NodeDto {
  @ApiProperty()
  @IsString()
  stableIndex!: string;

  @ApiProperty()
  @IsString()
  name!: string;

  @ApiProperty()
  @IsNumber()
  x!: number;

  @ApiProperty()
  @IsNumber()
  y!: number;
}

export class EdgeDto {
  @ApiProperty()
  @IsString()
  stableIndex!: string;

  @ApiProperty()
  @IsString()
  from!: string;

  @ApiProperty()
  @IsString()
  to!: string;
}

export class StaticObjectsDto {
  @ApiProperty()
  @IsMongoId()
  id!: string;

  @ApiProperty()
  @IsString()
  name!: string;

  @ApiProperty({ type: [NodeDto] })
  @IsArray()
  nodes!: NodeDto[];

  @ApiProperty({ type: [EdgeDto] })
  @IsArray()
  edges!: EdgeDto[];

  @ApiProperty()
  @IsBoolean()
  isRunning!: boolean;
}
