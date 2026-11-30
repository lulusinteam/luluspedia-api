import { Body, Headers, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import { UserController } from '../../utils/decorators/api-controllers.decorator';
import { ApiJSendResponse } from '../../utils/swagger-jsend.decorator';
import {
  GoogleFormSubmissionDto,
  GoogleFormSubmissionResultDto,
} from './dto/google-form-submission.dto';
import { GoogleFormService } from './google-form.service';

@UserController('webhooks/google-form', { isPublic: true })
export class GoogleFormController {
  constructor(private readonly service: GoogleFormService) {}

  @Post()
  @ApiHeader({ name: 'x-webhook-secret', required: true })
  @ApiJSendResponse(GoogleFormSubmissionResultDto)
  @HttpCode(HttpStatus.OK)
  public submit(
    @Headers('x-webhook-secret') secret: string | undefined,
    @Body() dto: GoogleFormSubmissionDto,
  ): Promise<GoogleFormSubmissionResultDto> {
    this.service.assertSecret(secret);
    return this.service.register(dto);
  }
}
