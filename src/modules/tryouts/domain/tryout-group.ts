import { ApiProperty } from '@nestjs/swagger';

export class TryoutGroup {
  @ApiProperty({
    type: String,
  })
  id: string;

  @ApiProperty({
    type: String,
    example: 'Tes Wawasan Kebangsaan',
  })
  label: string;

  @ApiProperty({
    type: Number,
    example: 1,
  })
  orderNumber: number;

  @ApiProperty({
    type: Number,
    example: 65,
  })
  passingGrade: number;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}
