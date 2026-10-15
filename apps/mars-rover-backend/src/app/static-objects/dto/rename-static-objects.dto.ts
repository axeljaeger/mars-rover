import { ApiProperty } from "@nestjs/swagger";
import { IsNotEmpty, IsString } from "class-validator";

export class RenameStaticObjectsDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  name: string;
}
