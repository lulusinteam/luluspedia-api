import { HttpStatus, Injectable } from '@nestjs/common';
import { isEmail } from 'class-validator';
import { ApiException } from '../../utils/exceptions/api.exception';
import { CreateUserDto } from './dto/create-user.dto';
import { NullableType } from '../../utils/types/nullable.type';
import { FilterUserDto, SortUserDto } from './dto/query-user.dto';
import { UserRepository } from './infrastructure/persistence/user.repository';
import { User } from './domain/user';
import bcrypt from 'bcryptjs';
import { AuthProvidersEnum } from '../auth/auth-providers.enum';
import { FilesService } from '../files/files.service';
import { RoleEnum } from '../roles/roles.enum';
import { StatusEnum } from '../statuses/statuses.enum';
import { IPaginationOptions } from '../../utils/types/pagination-options';
import { FileType } from '../files/domain/file';
import { Role } from '../roles/domain/role';
import { Status } from '../statuses/domain/status';
import { UpdateUserDto } from './dto/update-user.dto';
import { ImportUsersDto } from './dto/import-users.dto';
import {
  ImportUserRowResultDto,
  ImportUsersResultDto,
} from './dto/import-users-result.dto';

import { NotificationsService } from '../notifications/services/notifications.service';

@Injectable()
export class UsersService {
  constructor(
    private readonly usersRepository: UserRepository,
    private readonly filesService: FilesService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async create(createUserDto: CreateUserDto): Promise<User> {
    // Do not remove comment below.
    // <creating-property />

    let email: string | null = null;

    if (createUserDto.email) {
      const userObject = await this.usersRepository.findByEmail(
        createUserDto.email,
      );
      if (userObject) {
        throw ApiException.validation({ email: 'emailAlreadyExists' });
      }
      email = createUserDto.email;
    }

    let photo: FileType | null | undefined = undefined;

    if (createUserDto.photo?.id) {
      const fileObject = await this.filesService.findById(
        createUserDto.photo.id,
      );
      if (!fileObject) {
        throw ApiException.validation({ photo: 'imageNotExists' });
      }
      photo = fileObject;
    } else if (createUserDto.photo === null) {
      photo = null;
    }

    let role: Role | undefined = undefined;

    if (createUserDto.role?.id) {
      const roleObject = Object.values(RoleEnum)
        .map(String)
        .includes(String(createUserDto.role.id));
      if (!roleObject) {
        throw ApiException.validation({ role: 'roleNotExists' });
      }

      role = {
        id: createUserDto.role.id,
      };
    }

    let status: Status | undefined = {
      id: StatusEnum.active,
    };

    if ((createUserDto as any).status?.id) {
      status = {
        id: (createUserDto as any).status.id,
      };
    }

    const user = await this.usersRepository.create({
      // Do not remove comment below.
      // <creating-property-payload />
      firstName: createUserDto.firstName,
      lastName: createUserDto.lastName,
      email: email,
      photo: photo,
      role: role,
      status: status,
      provider: createUserDto.provider ?? AuthProvidersEnum.email,
      socialId: createUserDto.socialId,
    });

    // Notify registration
    this.notificationsService
      .notifyUserRegistered(
        user.id,
        `${user.firstName || 'User'} ${user.lastName || ''}`,
        user.email || 'No Email',
      )
      .catch(e => console.error('Notification error:', e));

    return user;
  }

  /**
   * Import user dari CSV (sudah di-parse client). Hanya kolom email:
   * user dibuat role User, status Active, nama kosong (diisi saat login pertama).
   */
  async importUsers(dto: ImportUsersDto): Promise<ImportUsersResultDto> {
    const seen = new Set<string>();
    const rows: ImportUserRowResultDto[] = dto.rows.map(({ row, email }) => {
      const normalized = email?.toLowerCase().trim() || null;

      if (!normalized) {
        return {
          row,
          email: null,
          result: 'failed',
          errors: { email: 'emailRequired' },
        };
      }
      if (!isEmail(normalized)) {
        return {
          row,
          email: normalized,
          result: 'failed',
          errors: { email: 'emailInvalid' },
        };
      }
      if (seen.has(normalized)) {
        return {
          row,
          email: normalized,
          result: 'failed',
          errors: { email: 'duplicateInFile' },
        };
      }
      seen.add(normalized);
      return { row, email: normalized, result: 'created' };
    });

    const existing = new Set(
      await this.usersRepository.findExistingEmails([...seen]),
    );
    for (const item of rows) {
      if (item.result === 'created' && existing.has(item.email as string)) {
        item.result = 'skipped';
        item.errors = { email: 'emailAlreadyExists' };
      }
    }

    const toCreate = rows.filter(item => item.result === 'created');

    if (!dto.dryRun && toCreate.length) {
      try {
        await this.usersRepository.createMany(
          toCreate.map(item => ({
            email: item.email,
            firstName: null,
            lastName: null,
            provider: AuthProvidersEnum.email,
            socialId: null,
            role: { id: RoleEnum.user },
            status: { id: StatusEnum.active },
          })),
        );
      } catch (error) {
        // Email diambil proses lain di antara cek dan insert; transaksi sudah rollback.
        if (error?.code === '23505') {
          throw ApiException.fail(
            'importConflict',
            { rows: 'importConflict' },
            HttpStatus.CONFLICT,
          );
        }
        throw error;
      }
    }

    const count = (result: ImportUserRowResultDto['result']) =>
      rows.filter(item => item.result === result).length;

    return {
      dryRun: dto.dryRun,
      summary: {
        total: rows.length,
        created: count('created'),
        skipped: count('skipped'),
        failed: count('failed'),
      },
      rows,
    };
  }

  findManyWithPagination({
    filterOptions,
    sortOptions,
    paginationOptions,
  }: {
    filterOptions?: FilterUserDto | null;
    sortOptions?: SortUserDto[] | null;
    paginationOptions: IPaginationOptions;
  }): Promise<User[]> {
    return this.usersRepository.findManyWithPagination({
      filterOptions,
      sortOptions,
      paginationOptions,
    });
  }

  findById(id: User['id']): Promise<NullableType<User>> {
    return this.usersRepository.findById(id);
  }

  findByIds(ids: User['id'][]): Promise<User[]> {
    return this.usersRepository.findByIds(ids);
  }

  findByEmail(email: User['email']): Promise<NullableType<User>> {
    return this.usersRepository.findByEmail(email);
  }

  findBySocialIdAndProvider({
    socialId,
    provider,
  }: {
    socialId: User['socialId'];
    provider: User['provider'];
  }): Promise<NullableType<User>> {
    return this.usersRepository.findBySocialIdAndProvider({
      socialId,
      provider,
    });
  }

  async update(
    id: User['id'],
    updateUserDto: UpdateUserDto,
  ): Promise<User | null> {
    // Do not remove comment below.
    // <updating-property />

    const userObject = await this.usersRepository.findById(id);

    if (!userObject) {
      return null;
    }

    let password: string | undefined = undefined;

    if (updateUserDto.password) {
      if (userObject.password !== updateUserDto.password) {
        const salt = await bcrypt.genSalt();
        password = await bcrypt.hash(updateUserDto.password, salt);
      }
    }

    let email: string | null | undefined = undefined;

    if (updateUserDto.email) {
      const userObject = await this.usersRepository.findByEmail(
        updateUserDto.email,
      );

      if (userObject && userObject.id !== id) {
        throw ApiException.validation({ email: 'emailAlreadyExists' });
      }

      email = updateUserDto.email;
    } else if (updateUserDto.email === null) {
      email = null;
    }

    let photo: FileType | null | undefined = undefined;

    if (updateUserDto.photo?.id) {
      const fileObject = await this.filesService.findById(
        updateUserDto.photo.id,
      );
      if (!fileObject) {
        throw ApiException.validation({ photo: 'imageNotExists' });
      }
      photo = fileObject;
    } else if (updateUserDto.photo === null) {
      photo = null;
    }

    let role: Role | undefined = undefined;

    if (updateUserDto.role?.id) {
      const roleObject = Object.values(RoleEnum)
        .map(String)
        .includes(String(updateUserDto.role.id));
      if (!roleObject) {
        throw ApiException.validation({ role: 'roleNotExists' });
      }

      role = {
        id: updateUserDto.role.id,
      };
    }

    let status: Status | undefined = !userObject.status
      ? {
          id: StatusEnum.active,
        }
      : undefined;

    if ((updateUserDto as any).status?.id) {
      status = {
        id: (updateUserDto as any).status.id,
      };
    }

    return this.usersRepository.update(id, {
      // Do not remove comment below.
      // <updating-property-payload />
      firstName: updateUserDto.firstName,
      lastName: updateUserDto.lastName,
      email,
      password,
      photo,
      role,
      status,
      provider: updateUserDto.provider,
      socialId: updateUserDto.socialId,
    });
  }

  async remove(id: User['id']): Promise<void> {
    await this.usersRepository.remove(id);
  }
}
