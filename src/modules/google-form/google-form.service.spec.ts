import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { HttpStatus } from '@nestjs/common';
import { GoogleFormService } from './google-form.service';
import { UsersService } from '../users/users.service';
import { MailService } from '../mail/mail.service';
import { AuthProvidersEnum } from '../auth/auth-providers.enum';
import { RoleEnum } from '../roles/roles.enum';

describe('GoogleFormService', () => {
  let service: GoogleFormService;
  const SECRET = 'a'.repeat(32);

  const usersService = {
    findByEmail: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const configService = { get: jest.fn(), getOrThrow: jest.fn() };
  const mailService = { sendRegistrationSuccess: jest.fn() };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GoogleFormService,
        { provide: UsersService, useValue: usersService },
        { provide: MailService, useValue: mailService },
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    service = module.get<GoogleFormService>(GoogleFormService);

    jest.clearAllMocks();
    configService.get.mockReturnValue(SECRET);
  });

  describe('assertSecret', () => {
    it('should accept matching secret', () => {
      expect(() => service.assertSecret(SECRET)).not.toThrow();
    });

    it.each([undefined, '', 'wrong'])(
      'should reject secret %p with 401',
      received => {
        expect(() => service.assertSecret(received)).toThrow(
          expect.objectContaining({ status: HttpStatus.UNAUTHORIZED }),
        );
      },
    );

    it('should return 503 when secret is not configured', () => {
      configService.get.mockReturnValue(undefined);
      expect(() => service.assertSecret(SECRET)).toThrow(
        expect.objectContaining({ status: HttpStatus.SERVICE_UNAVAILABLE }),
      );
    });
  });

  describe('register', () => {
    it('should create user with split name', async () => {
      usersService.findByEmail.mockResolvedValue(null);

      await expect(
        service.register({
          email: 'siti@example.com',
          name: 'Siti  Nur Rahma',
        }),
      ).resolves.toEqual({ result: 'created' });

      expect(usersService.create).toHaveBeenCalledWith({
        email: 'siti@example.com',
        firstName: 'Siti',
        lastName: 'Nur Rahma',
        provider: AuthProvidersEnum.email,
        role: { id: RoleEnum.user },
      });
      expect(mailService.sendRegistrationSuccess).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'siti@example.com',
          data: expect.objectContaining({ name: 'Siti  Nur Rahma' }),
        }),
      );
    });

    it('should still succeed when registration mail fails', async () => {
      usersService.findByEmail.mockResolvedValue(null);
      mailService.sendRegistrationSuccess.mockRejectedValueOnce(
        new Error('ECONNREFUSED'),
      );

      await expect(
        service.register({ email: 'siti@example.com', name: 'Siti' }),
      ).resolves.toEqual({ result: 'created' });
    });

    it('should keep existing user name untouched', async () => {
      usersService.findByEmail.mockResolvedValue({
        id: '1',
        firstName: 'Old',
      });

      await expect(
        service.register({ email: 'siti@example.com', name: 'Siti' }),
      ).resolves.toEqual({ result: 'existing' });

      expect(usersService.update).not.toHaveBeenCalled();
      expect(usersService.create).not.toHaveBeenCalled();
      expect(mailService.sendRegistrationSuccess).not.toHaveBeenCalled();
    });

    it('should fill name of existing user without name', async () => {
      usersService.findByEmail.mockResolvedValue({ id: '1', firstName: null });

      await service.register({ email: 'siti@example.com', name: 'Siti' });

      expect(usersService.update).toHaveBeenCalledWith('1', {
        firstName: 'Siti',
        lastName: null,
      });
      expect(mailService.sendRegistrationSuccess).toHaveBeenCalled();
    });

    it('should treat unique violation as existing', async () => {
      usersService.findByEmail.mockResolvedValue(null);
      usersService.create.mockRejectedValue({ code: '23505' });

      await expect(
        service.register({ email: 'siti@example.com', name: 'Siti' }),
      ).resolves.toEqual({ result: 'existing' });
    });
  });
});
