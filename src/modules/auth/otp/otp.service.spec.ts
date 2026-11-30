import { HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test, TestingModule } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import { OtpService } from './otp.service';
import { AuthOtpEntity } from './auth-otp.entity';
import { MailService } from '../../mail/mail.service';
import { ApiException } from '../../../utils/exceptions/api.exception';

describe('OtpService', () => {
  let service: OtpService;

  const queryBuilder = {
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    returning: jest.fn().mockReturnThis(),
    getRawOne: jest.fn(),
    execute: jest.fn(),
  };

  const otpRepository = {
    findOne: jest.fn(),
    count: jest.fn(),
    update: jest.fn(),
    create: jest.fn(data => data),
    save: jest.fn(),
    delete: jest.fn(),
    createQueryBuilder: jest.fn(() => queryBuilder),
  };

  const mailService = { sendOtp: jest.fn() };

  const authConfig = {
    otpExpires: '5m',
    otpResendCooldown: '60s',
    otpMaxAttempts: 5,
    otpWindow: '15m',
    otpWindowMax: 5,
    otpDailyFailMax: 20,
  };

  const getError = (promise: Promise<unknown>) =>
    promise.then(
      () => {
        throw new Error('expected rejection');
      },
      (error: ApiException) => error,
    );

  beforeEach(async () => {
    jest.clearAllMocks();
    queryBuilder.getRawOne.mockResolvedValue({ failed: '0' });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OtpService,
        {
          provide: getRepositoryToken(AuthOtpEntity),
          useValue: otpRepository,
        },
        { provide: MailService, useValue: mailService },
        {
          provide: ConfigService,
          useValue: { getOrThrow: jest.fn(() => authConfig) },
        },
      ],
    }).compile();

    service = module.get(OtpService);
  });

  describe('request', () => {
    it('should stores only a bcrypt hash and mails the plaintext code', async () => {
      otpRepository.findOne.mockResolvedValue(null);
      otpRepository.count.mockResolvedValue(0);
      otpRepository.save.mockImplementation(data =>
        Promise.resolve({ id: 'otp-1', ...data }),
      );

      const result = await service.request('a@b.co', { isAdmin: false });

      const saved = otpRepository.save.mock.calls[0][0];
      const mailed = mailService.sendOtp.mock.calls[0][0].data.code;
      expect(mailed).toMatch(/^\d{6}$/);
      expect(saved.codeHash).toMatch(/^\$2[ab]\$10\$/);
      expect(await bcrypt.compare(mailed, saved.codeHash)).toBe(true);
      expect(result).toEqual(
        expect.objectContaining({ expiresIn: 300, resendAfter: 60 }),
      );
    });

    it('should deletes the row and returns 503 when the mail cannot be sent', async () => {
      otpRepository.findOne.mockResolvedValue(null);
      otpRepository.count.mockResolvedValue(0);
      otpRepository.save.mockResolvedValue({ id: 'otp-1' });
      mailService.sendOtp.mockRejectedValueOnce(new Error('ECONNREFUSED'));

      const error = await getError(
        service.request('a@b.co', { isAdmin: false }),
      );

      expect(error.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
      expect(otpRepository.delete).toHaveBeenCalledWith({ id: 'otp-1' });
    });

    it('should rejects a resend inside the cooldown', async () => {
      otpRepository.findOne.mockResolvedValue({
        lastSentAt: new Date(Date.now() - 10_000),
      });

      const error = await getError(
        service.request('a@b.co', { isAdmin: false }),
      );

      expect(error.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      expect(error.errors).toEqual(
        expect.objectContaining({ email: 'otpCooldown', retryAfter: 50 }),
      );
      expect(otpRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('verify', () => {
    const activeOtp = async (code: string, attempts = 0) => ({
      id: 'otp-1',
      codeHash: await bcrypt.hash(code, 4),
      expiresAt: new Date(Date.now() + 60_000),
      attempts,
    });

    it('should reports remaining attempts on a wrong code', async () => {
      otpRepository.findOne.mockResolvedValue(await activeOtp('123456'));
      queryBuilder.execute.mockResolvedValueOnce({ raw: [{ attempts: 1 }] });

      const error = await getError(service.verify('a@b.co', '000000'));

      expect(error.errors).toEqual({
        code: 'otpInvalid',
        remainingAttempts: 4,
      });
    });

    it('should consumes the code on the last failed attempt', async () => {
      otpRepository.findOne.mockResolvedValue(await activeOtp('123456', 4));
      queryBuilder.execute.mockResolvedValueOnce({ raw: [{ attempts: 5 }] });

      const error = await getError(service.verify('a@b.co', '000000'));

      expect(error.errors).toEqual({ code: 'otpAttemptsExceeded' });
      expect(otpRepository.update).toHaveBeenCalled();
    });

    it('should rejects an expired code', async () => {
      otpRepository.findOne.mockResolvedValue({
        ...(await activeOtp('123456')),
        expiresAt: new Date(Date.now() - 1),
      });

      const error = await getError(service.verify('a@b.co', '123456'));

      expect(error.errors).toEqual({ code: 'otpExpired' });
    });

    it('should fails when another request consumed the code first', async () => {
      otpRepository.findOne.mockResolvedValue(await activeOtp('123456'));
      queryBuilder.execute.mockResolvedValueOnce({ affected: 0 });

      const error = await getError(service.verify('a@b.co', '123456'));

      expect(error.errors).toEqual({ code: 'otpInvalid' });
    });

    it('should rejects every call once the daily failure limit is reached', async () => {
      queryBuilder.getRawOne.mockResolvedValue({ failed: '20' });

      const error = await getError(service.verify('a@b.co', '123456'));

      expect(error.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      expect(otpRepository.findOne).not.toHaveBeenCalled();
    });
  });
});
