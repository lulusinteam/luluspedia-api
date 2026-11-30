import {
  Body,
  Get,
  HttpCode,
  HttpStatus,
  Request,
  Post,
  UseGuards,
  Patch,
  Delete,
  SerializeOptions,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthOtpRequestDto } from './dto/auth-otp-request.dto';
import { AuthOtpVerifyDto } from './dto/auth-otp-verify.dto';
import { AuthOtpRequestResponseDto } from './dto/auth-otp-request-response.dto';
import { AuthConfirmEmailDto } from './dto/auth-confirm-email.dto';
import { AuthUpdateDto } from './dto/auth-update.dto';
import { AuthGuard } from '@nestjs/passport';
import { LoginResponseDto } from './dto/login-response.dto';
import { NullableType } from '../../utils/types/nullable.type';
import { User } from '../users/domain/user';
import { RefreshResponseDto } from './dto/refresh-response.dto';
import { ApiJSendResponse } from '../../utils/swagger-jsend.decorator';
import { RoleEnum } from '../roles/roles.enum';
import { UserController } from '../../utils/decorators/api-controllers.decorator';

@UserController('auth', { isPublic: true })
export class AuthController {
  constructor(private readonly service: AuthService) {}

  @Post('email/otp/request')
  @ApiJSendResponse(AuthOtpRequestResponseDto)
  @HttpCode(HttpStatus.OK)
  public requestOtp(
    @Body() dto: AuthOtpRequestDto,
  ): Promise<AuthOtpRequestResponseDto> {
    return this.service.requestOtp(dto, RoleEnum.user);
  }

  @SerializeOptions({ groups: ['me'] })
  @Post('email/otp/verify')
  @ApiJSendResponse(LoginResponseDto)
  @HttpCode(HttpStatus.OK)
  public verifyOtp(@Body() dto: AuthOtpVerifyDto): Promise<LoginResponseDto> {
    return this.service.verifyOtp(dto, RoleEnum.user);
  }

  @Post('email/confirm/new')
  @HttpCode(HttpStatus.NO_CONTENT)
  async confirmNewEmail(
    @Body() confirmEmailDto: AuthConfirmEmailDto,
  ): Promise<void> {
    return this.service.confirmNewEmail(confirmEmailDto.hash);
  }

  @SerializeOptions({ groups: ['me'] })
  @Get('me')
  @UseGuards(AuthGuard('jwt'))
  @ApiJSendResponse(User)
  public me(@Request() request): Promise<NullableType<User>> {
    return this.service.me(request.user);
  }

  @SerializeOptions({ groups: ['me'] })
  @Post('refresh')
  @UseGuards(AuthGuard('jwt-refresh'))
  @ApiJSendResponse(RefreshResponseDto)
  @HttpCode(HttpStatus.OK)
  public refresh(@Request() request): Promise<RefreshResponseDto> {
    return this.service.refreshToken({
      sessionId: request.user.sessionId,
      hash: request.user.hash,
    });
  }

  @Post('logout')
  @UseGuards(AuthGuard('jwt'))
  @HttpCode(HttpStatus.NO_CONTENT)
  public async logout(@Request() request): Promise<void> {
    await this.service.logout({ sessionId: request.user.sessionId });
  }

  @SerializeOptions({ groups: ['me'] })
  @Patch('me')
  @UseGuards(AuthGuard('jwt'))
  @ApiJSendResponse(User)
  public update(
    @Request() request,
    @Body() userDto: AuthUpdateDto,
  ): Promise<NullableType<User>> {
    return this.service.update(request.user, userDto);
  }

  @Delete('me')
  @UseGuards(AuthGuard('jwt'))
  @HttpCode(HttpStatus.NO_CONTENT)
  public async delete(@Request() request): Promise<void> {
    return this.service.softDelete(request.user);
  }
}
