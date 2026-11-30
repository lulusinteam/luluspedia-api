import { Test, TestingModule } from '@nestjs/testing';
import { UsersService } from './users.service';
import { UserRepository } from './infrastructure/persistence/user.repository';
import { FilesService } from '../files/files.service';
import { AuthProvidersEnum } from '../auth/auth-providers.enum';
import { RoleEnum } from '../roles/roles.enum';
import { StatusEnum } from '../statuses/statuses.enum';
import { ApiException } from '../../utils/exceptions/api.exception';
import { HttpStatus } from '@nestjs/common';
import { NotificationsService } from '../notifications/services/notifications.service';

jest.mock('bcryptjs', () => ({
  genSalt: jest.fn().mockResolvedValue('salt'),
  hash: jest
    .fn()
    .mockImplementation((password: string) => `hashed-${password}`),
}));

describe('UsersService', () => {
  let service: UsersService;
  const userRepository = {
    create: jest.fn(),
    findManyWithPagination: jest.fn(),
    findById: jest.fn(),
    findByIds: jest.fn(),
    findByEmail: jest.fn(),
    findBySocialIdAndProvider: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    createMany: jest.fn(),
    findExistingEmails: jest.fn(),
  };

  const filesService = {
    findById: jest.fn(),
  };

  const notificationsService = {
    notifyUserRegistered: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: UserRepository,
          useValue: userRepository,
        },
        {
          provide: FilesService,
          useValue: filesService,
        },
        {
          provide: NotificationsService,
          useValue: notificationsService,
        },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);

    jest.clearAllMocks();
  });

  describe('create', () => {
    it('should create user without password and with normalized relations', async () => {
      const dto = {
        email: 'user@example.com',
        firstName: 'John',
        lastName: 'Doe',
        role: { id: RoleEnum.user },
        status: { id: StatusEnum.active },
      };
      const createdUser = {
        id: 1,
        email: dto.email,
        firstName: dto.firstName,
        lastName: dto.lastName,
      };

      userRepository.findByEmail.mockResolvedValue(null);
      filesService.findById.mockResolvedValue(null);
      userRepository.create.mockResolvedValue(createdUser);

      const result = await service.create(dto as any);

      expect(userRepository.findByEmail).toHaveBeenCalledWith(dto.email);
      expect(userRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          email: dto.email,
          role: { id: dto.role.id },
          status: { id: dto.status.id },
          provider: AuthProvidersEnum.email,
        }),
      );
      expect(userRepository.create.mock.calls[0][0]).not.toHaveProperty(
        'password',
      );
      expect(notificationsService.notifyUserRegistered).toHaveBeenCalled();
      expect(result).toEqual(createdUser);
    });

    it('should throw when email already exists', async () => {
      const dto = {
        email: 'existing@example.com',
        password: 'secret',
        firstName: 'John',
        lastName: 'Doe',
      };
      userRepository.findByEmail.mockResolvedValue({ id: 1 });

      await expect(service.create(dto as any)).rejects.toBeInstanceOf(
        ApiException,
      );
    });
  });

  describe('update', () => {
    it('should hash password when updating existing user', async () => {
      const id = '1';
      const dto = {
        password: 'new-secret',
      };

      userRepository.findById.mockResolvedValue({ id, password: 'old' });
      userRepository.update.mockResolvedValue({ id });

      const result = await service.update(id, dto as any);

      expect(userRepository.update).toHaveBeenCalledWith(
        id,
        expect.objectContaining({
          password: 'hashed-new-secret',
        }),
      );
      expect(result).toEqual({ id });
    });

    it('should throw when updating email that belongs to another user', async () => {
      const id = '1';
      const dto = {
        email: 'taken@example.com',
      };

      userRepository.findByEmail.mockResolvedValue({ id: '2' });

      await expect(service.update(id, dto as any)).rejects.toBeInstanceOf(
        ApiException,
      );
    });
  });

  describe('remove', () => {
    it('should delegate removal to repository', async () => {
      const id = '123';
      userRepository.remove.mockResolvedValue(undefined);

      await service.remove(id as any);

      expect(userRepository.remove).toHaveBeenCalledWith(id);
    });
  });

  describe('importUsers', () => {
    const rows = [
      { row: 2, email: ' New@Example.com ' },
      { row: 3, email: 'new@example.com' },
      { row: 4, email: 'not-an-email' },
      { row: 5, email: '' },
      { row: 6, email: 'existing@example.com' },
      { row: 7, email: 'second@example.com' },
    ];

    it('should report every row without writing on dry-run', async () => {
      userRepository.findExistingEmails.mockResolvedValue([
        'existing@example.com',
      ]);

      const result = await service.importUsers({ dryRun: true, rows });

      expect(userRepository.findExistingEmails).toHaveBeenCalledWith([
        'new@example.com',
        'existing@example.com',
        'second@example.com',
      ]);
      expect(userRepository.createMany).not.toHaveBeenCalled();
      expect(result.summary).toEqual({
        total: 6,
        created: 2,
        skipped: 1,
        failed: 3,
      });
      expect(result.rows).toEqual([
        { row: 2, email: 'new@example.com', result: 'created' },
        {
          row: 3,
          email: 'new@example.com',
          result: 'failed',
          errors: { email: 'duplicateInFile' },
        },
        {
          row: 4,
          email: 'not-an-email',
          result: 'failed',
          errors: { email: 'emailInvalid' },
        },
        {
          row: 5,
          email: null,
          result: 'failed',
          errors: { email: 'emailRequired' },
        },
        {
          row: 6,
          email: 'existing@example.com',
          result: 'skipped',
          errors: { email: 'emailAlreadyExists' },
        },
        { row: 7, email: 'second@example.com', result: 'created' },
      ]);
    });

    it('should insert only created rows as active users on commit', async () => {
      userRepository.findExistingEmails.mockResolvedValue([
        'existing@example.com',
      ]);
      userRepository.createMany.mockResolvedValue([]);

      const result = await service.importUsers({ dryRun: false, rows });

      expect(userRepository.createMany).toHaveBeenCalledTimes(1);
      const inserted = userRepository.createMany.mock.calls[0][0];
      expect(inserted.map(user => user.email)).toEqual([
        'new@example.com',
        'second@example.com',
      ]);
      expect(inserted[0]).toEqual(
        expect.objectContaining({
          firstName: null,
          lastName: null,
          provider: AuthProvidersEnum.email,
          role: { id: RoleEnum.user },
          status: { id: StatusEnum.active },
        }),
      );
      expect(inserted[0]).not.toHaveProperty('password');
      expect(result.dryRun).toBe(false);
      expect(result.summary.created).toBe(2);
    });

    it('should return 409 when an email is taken between check and insert', async () => {
      userRepository.findExistingEmails.mockResolvedValue([]);
      userRepository.createMany.mockRejectedValue({ code: '23505' });

      const error = await service
        .importUsers({ dryRun: false, rows: [{ row: 2, email: 'a@b.co' }] })
        .catch(e => e);

      expect(error).toBeInstanceOf(ApiException);
      expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
    });
  });
});
