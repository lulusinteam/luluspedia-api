import { Injectable } from '@nestjs/common';
import { ApiException } from '../../utils/exceptions/api.exception';
import ms from 'ms';
import crypto from 'crypto';
import { randomStringGenerator } from '@nestjs/common/utils/random-string-generator.util';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { AuthOtpRequestDto } from './dto/auth-otp-request.dto';
import { AuthOtpVerifyDto } from './dto/auth-otp-verify.dto';
import { AuthOtpRequestResponseDto } from './dto/auth-otp-request-response.dto';
import { OtpService } from './otp/otp.service';
import { AuthProvidersEnum } from './auth-providers.enum';
import { AuthUpdateDto } from './dto/auth-update.dto';
import { SocialInterface } from '../social/interfaces/social.interface';
import { NullableType } from '../../utils/types/nullable.type';
import { LoginResponseDto } from './dto/login-response.dto';
import { ConfigService } from '@nestjs/config';
import { JwtRefreshPayloadType } from './strategies/types/jwt-refresh-payload.type';
import { JwtPayloadType } from './strategies/types/jwt-payload.type';
import { UsersService } from '../users/users.service';
import { AllConfigType } from '../../config/config.type';
import { MailService } from '../mail/mail.service';
import { RoleEnum } from '../roles/roles.enum';
import { Session } from '../session/domain/session';
import { SessionService } from '../session/session.service';
import { StatusEnum } from '../statuses/statuses.enum';
import { User } from '../users/domain/user';

import { NotificationsService } from '../notifications/services/notifications.service';

@Injectable()
export class AuthService {
  constructor(
    private jwtService: JwtService,
    private usersService: UsersService,
    private sessionService: SessionService,
    private mailService: MailService,
    private configService: ConfigService<AllConfigType>,
    private notificationsService: NotificationsService,
    private otpService: OtpService,
  ) {}

  async requestOtp(
    dto: AuthOtpRequestDto,
    scope: RoleEnum,
  ): Promise<AuthOtpRequestResponseDto> {
    const user = await this.usersService.findByEmail(dto.email);
    if (!this.isOwnerLogin(dto.email, scope)) {
      this.assertScope(user, scope);
    }

    return this.otpService.request(dto.email, {
      isAdmin: scope === RoleEnum.admin,
      name: [user?.firstName, user?.lastName].filter(Boolean).join(' ') || null,
    });
  }

  async verifyOtp(
    dto: AuthOtpVerifyDto,
    scope: RoleEnum,
  ): Promise<LoginResponseDto> {
    const isOwner = this.isOwnerLogin(dto.email, scope);
    let user = await this.usersService.findByEmail(dto.email);
    if (!isOwner) {
      this.assertScope(user, scope);
    }

    await this.otpService.verify(dto.email, dto.code);

    if (isOwner) {
      user = await this.ensureOwnerAdmin(dto.email, user);
    } else if (!user && scope === RoleEnum.user) {
      user = await this.registerOtpUser(dto.email);
    }
    if (!user) {
      throw ApiException.validation({ email: 'adminNotFound' });
    }

    const loginResponse = await this.createLoginSession(user);

    return {
      ...loginResponse,
      isNewUser: !user.firstName,
    };
  }

  /** Owner (EMAIL_OWNER) selalu boleh minta OTP di domain admin. */
  private isOwnerLogin(email: string, scope: RoleEnum): boolean {
    const ownerEmail = this.configService.get('auth.ownerEmail', {
      infer: true,
    });
    return (
      scope === RoleEnum.admin &&
      !!ownerEmail &&
      email.trim().toLowerCase() === ownerEmail
    );
  }

  /**
   * Dipanggil setelah OTP owner valid: buat akun admin bila belum ada,
   * atau naikkan role ke admin bila akun sudah ada sebagai user.
   */
  private async ensureOwnerAdmin(
    email: string,
    user: NullableType<User>,
  ): Promise<NullableType<User>> {
    if (!user) {
      const created = await this.usersService.create({
        email,
        firstName: null,
        lastName: null,
        provider: AuthProvidersEnum.email,
        role: { id: RoleEnum.admin },
      });
      return this.usersService.findById(created.id);
    }

    if (user.role?.id?.toString() !== RoleEnum.admin.toString()) {
      return this.usersService.update(user.id, {
        role: { id: RoleEnum.admin },
      });
    }

    return user;
  }

  /**
   * Pendaftaran mandiri di domain user: dibuat setelah OTP valid,
   * nama kosong supaya client lanjut ke complete-profile (isNewUser).
   */
  private async registerOtpUser(email: string): Promise<NullableType<User>> {
    const created = await this.usersService.create({
      email,
      firstName: null,
      lastName: null,
      provider: AuthProvidersEnum.email,
      role: { id: RoleEnum.user },
    });
    return this.usersService.findById(created.id);
  }

  /**
   * Domain admin hanya untuk akun admin (kecuali owner, lihat isOwnerLogin).
   * Domain user menolak akun admin; email yang belum terdaftar boleh minta
   * OTP dan akunnya dibuat saat verify (registerOtpUser).
   */
  private assertScope(user: NullableType<User>, scope: RoleEnum): void {
    const roleId = user?.role?.id?.toString();

    if (scope === RoleEnum.admin) {
      if (!user || roleId !== RoleEnum.admin.toString()) {
        throw ApiException.validation({ email: 'adminNotFound' });
      }
      return;
    }

    if (user && roleId === RoleEnum.admin.toString()) {
      throw ApiException.validation({ email: 'forbiddenRole' });
    }
  }

  private async createLoginSession(user: User): Promise<LoginResponseDto> {
    const hash = crypto
      .createHash('sha256')
      .update(randomStringGenerator())
      .digest('hex');

    const session = await this.sessionService.create({
      user,
      hash,
    });

    const { token, refreshToken, tokenExpires } = await this.getTokensData({
      id: user.id,
      role: user.role,
      sessionId: session.id,
      hash,
    });

    // Notify login
    await this.notificationsService
      .notifyAuthLogin(user.id, user.email || 'User')
      .catch(e => console.error('Notification error:', e));

    return {
      refreshToken,
      token,
      tokenExpires,
      user,
    };
  }

  async validateSocialLogin(
    authProvider: string,
    socialData: SocialInterface,
  ): Promise<LoginResponseDto> {
    let user: NullableType<User> = null;
    const socialEmail = socialData.email?.toLowerCase();
    let userByEmail: NullableType<User> = null;

    if (socialEmail) {
      userByEmail = await this.usersService.findByEmail(socialEmail);
    }

    if (socialData.id) {
      user = await this.usersService.findBySocialIdAndProvider({
        socialId: socialData.id,
        provider: authProvider,
      });
    }

    if (user) {
      if (socialEmail && !userByEmail) {
        user.email = socialEmail;
      }
      await this.usersService.update(user.id, user);
    } else if (userByEmail) {
      user = userByEmail;
    } else if (socialData.id) {
      const role = {
        id: RoleEnum.user,
      };
      user = await this.usersService.create({
        email: socialEmail ?? null,
        firstName: socialData.firstName ?? null,
        lastName: socialData.lastName ?? null,
        socialId: socialData.id,
        provider: authProvider,
        role,
      });

      user = await this.usersService.findById(user.id);
    }

    if (!user) {
      throw ApiException.validation({ user: 'userNotFound' });
    }

    const hash = crypto
      .createHash('sha256')
      .update(randomStringGenerator())
      .digest('hex');

    const session = await this.sessionService.create({
      user,
      hash,
    });

    const {
      token: jwtToken,
      refreshToken,
      tokenExpires,
    } = await this.getTokensData({
      id: user.id,
      role: user.role,
      sessionId: session.id,
      hash,
    });

    // Notify login
    await this.notificationsService
      .notifyAuthLogin(user.id, user.email || 'User')
      .catch(e => console.error('Notification error:', e));

    return {
      refreshToken,
      token: jwtToken,
      tokenExpires,
      user,
    };
  }

  async confirmNewEmail(hash: string): Promise<void> {
    let userId: User['id'];
    let newEmail: User['email'];

    try {
      const jwtData = await this.jwtService.verifyAsync<{
        confirmEmailUserId: User['id'];
        newEmail: User['email'];
      }>(hash, {
        secret: this.configService.getOrThrow('auth.confirmEmailSecret', {
          infer: true,
        }),
      });

      userId = jwtData.confirmEmailUserId;
      newEmail = jwtData.newEmail;
    } catch {
      throw ApiException.validation({
        hash: 'invalidHash',
      });
    }

    const user = await this.usersService.findById(userId);

    if (!user) {
      throw ApiException.notFound();
    }

    user.email = newEmail;
    user.status = {
      id: StatusEnum.active,
    };

    await this.usersService.update(user.id, user);
  }

  async me(userJwtPayload: JwtPayloadType): Promise<NullableType<User>> {
    return this.usersService.findById(userJwtPayload.id);
  }

  async update(
    userJwtPayload: JwtPayloadType,
    userDto: AuthUpdateDto,
  ): Promise<NullableType<User>> {
    const currentUser = await this.usersService.findById(userJwtPayload.id);

    if (!currentUser) {
      throw ApiException.validation({ user: 'userNotFound' });
    }

    let passwordChanged = false;
    if (userDto.password) {
      if (!userDto.oldPassword) {
        throw ApiException.validation({ oldPassword: 'missingOldPassword' });
      }

      if (!currentUser.password) {
        throw ApiException.validation({ oldPassword: 'incorrectOldPassword' });
      }

      const isValidOldPassword = await bcrypt.compare(
        userDto.oldPassword,
        currentUser.password,
      );

      if (!isValidOldPassword) {
        throw ApiException.validation({ oldPassword: 'incorrectOldPassword' });
      } else {
        passwordChanged = true;
        await this.sessionService.deleteByUserIdWithExclude({
          userId: currentUser.id,
          excludeSessionId: userJwtPayload.sessionId,
        });
      }
    }

    if (userDto.email && userDto.email !== currentUser.email) {
      const userByEmail = await this.usersService.findByEmail(userDto.email);

      if (userByEmail && userByEmail.id !== currentUser.id) {
        throw ApiException.validation({ email: 'emailExists' });
      }

      const hash = await this.jwtService.signAsync(
        {
          confirmEmailUserId: currentUser.id,
          newEmail: userDto.email,
        },
        {
          secret: this.configService.getOrThrow('auth.confirmEmailSecret', {
            infer: true,
          }),
          expiresIn: this.configService.getOrThrow('auth.confirmEmailExpires', {
            infer: true,
          }),
        },
      );

      await this.mailService.confirmNewEmail({
        to: userDto.email,
        data: {
          hash,
        },
      });
    }

    delete userDto.email;
    delete userDto.oldPassword;

    await this.usersService.update(userJwtPayload.id, userDto);

    if (passwordChanged) {
      await this.notificationsService
        .notifyAuthPasswordReset(currentUser.id, currentUser.email || 'User')
        .catch(e => console.error('Notification error:', e));
    }

    return this.usersService.findById(userJwtPayload.id);
  }

  async refreshToken(
    data: Pick<JwtRefreshPayloadType, 'sessionId' | 'hash'>,
  ): Promise<Omit<LoginResponseDto, 'user'>> {
    const session = await this.sessionService.findById(data.sessionId);

    if (!session) {
      throw ApiException.unauthorized();
    }

    if (session.hash !== data.hash) {
      throw ApiException.unauthorized();
    }

    const hash = crypto
      .createHash('sha256')
      .update(randomStringGenerator())
      .digest('hex');

    const user = await this.usersService.findById(session.user.id);

    if (!user?.role) {
      throw ApiException.unauthorized();
    }

    await this.sessionService.update(session.id, {
      hash,
    });

    const { token, refreshToken, tokenExpires } = await this.getTokensData({
      id: session.user.id,
      role: {
        id: user.role.id,
      },
      sessionId: session.id,
      hash,
    });

    return {
      token,
      refreshToken,
      tokenExpires,
    };
  }

  async softDelete(user: User): Promise<void> {
    await this.usersService.remove(user.id);
  }

  async logout(data: Pick<JwtRefreshPayloadType, 'sessionId'>) {
    return this.sessionService.deleteById(data.sessionId);
  }

  private async getTokensData(data: {
    id: User['id'];
    role: User['role'];
    sessionId: Session['id'];
    hash: Session['hash'];
  }) {
    const tokenExpiresIn = this.configService.getOrThrow('auth.expires', {
      infer: true,
    });

    const tokenExpires = Date.now() + ms(tokenExpiresIn);

    const [token, refreshToken] = await Promise.all([
      await this.jwtService.signAsync(
        {
          id: data.id,
          role: data.role,
          sessionId: data.sessionId,
        },
        {
          secret: this.configService.getOrThrow('auth.secret', { infer: true }),
          expiresIn: tokenExpiresIn,
        },
      ),
      await this.jwtService.signAsync(
        {
          sessionId: data.sessionId,
          hash: data.hash,
        },
        {
          secret: this.configService.getOrThrow('auth.refreshSecret', {
            infer: true,
          }),
          expiresIn: this.configService.getOrThrow('auth.refreshExpires', {
            infer: true,
          }),
        },
      ),
    ]);

    return {
      token,
      refreshToken,
      tokenExpires,
    };
  }
}
