import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { TryoutEntity } from '../entities/tryout.entity';
import { TryoutGroupEntity } from '../entities/tryout-group.entity';
import { QuestionEntity } from '../../../../../questions/infrastructure/persistence/relational/entities/question.entity';
import { QuestionMapper } from '../../../../../questions/infrastructure/persistence/relational/mappers/question.mapper';
import { TryoutGroupMapper } from '../mappers/tryout-group.mapper';
import { TryoutGroup } from '../../../../domain/tryout-group';
import { CategoryEntity } from '../../../../../categories/infrastructure/persistence/relational/entities/category.entity';
import { RatingEntity } from '../../../../../ratings/infrastructure/persistence/relational/entities/rating.entity';
import { WishlistEntity } from '../../../../../wishlists/infrastructure/persistence/relational/entities/wishlist.entity';
import { NullableType } from '../../../../../../utils/types/nullable.type';
import { Tryout } from '../../../../domain/tryout';
import { TryoutRepository } from '../../tryout.repository';
import { TryoutMapper } from '../mappers/tryout.mapper';
import { IPaginationOptions } from '../../../../../../utils/types/pagination-options';
import { ApiException } from '../../../../../../utils/exceptions/api.exception';
import { TryoutStatusEnum } from '../../../../tryouts.enum';

@Injectable()
export class TryoutRelationalRepository implements TryoutRepository {
  constructor(
    @InjectRepository(TryoutEntity)
    private readonly tryoutRepository: Repository<TryoutEntity>,
    @InjectRepository(CategoryEntity)
    private readonly categoryRepository: Repository<CategoryEntity>,
    @InjectRepository(TryoutGroupEntity)
    private readonly groupRepository: Repository<TryoutGroupEntity>,
  ) {}

  async create(data: Tryout): Promise<Tryout> {
    // Validate before persisting anything so a rejected payload leaves no
    // half-written tryout behind.
    this.validatePassingGradesFromPayload(data.groups, data.questions);

    const persistenceModel = TryoutMapper.toPersistence(data);

    // Questions and groups are persisted separately so that questions can
    // reference groups that do not have an id yet.
    delete (persistenceModel as any).questions;
    delete (persistenceModel as any).groups;

    // If category is provided by slug instead of UUID
    if (data.category && data.category.id) {
      if (!this.isUUID(data.category.id)) {
        const category = await this.categoryRepository.findOne({
          where: { slug: data.category.id },
        });
        if (category) {
          persistenceModel.category = category;
        }
      }
    }

    if (data.status) {
      persistenceModel.status = data.status;
    }

    if (data.scheduledAt) {
      persistenceModel.scheduledAt = new Date(data.scheduledAt);
    }

    if (data.publishedAt) {
      persistenceModel.publishedAt = new Date(data.publishedAt);
    }

    const newEntity = await this.tryoutRepository.save(
      this.tryoutRepository.create(persistenceModel),
    );

    const groupIdByKey = await this.saveGroups(newEntity.id, data.groups);
    await this.saveQuestions(newEntity.id, data.questions, groupIdByKey);

    // Reload with relations
    const finalEntity = await this.tryoutRepository.findOne({
      where: { id: newEntity.id },
      relations: {
        category: true,
        cover: true,
        groups: true,
      },
    });

    return TryoutMapper.toDomain(finalEntity!);
  }

  /**
   * Persist groups for a tryout and return a map of groupKey -> groupId.
   * The key is only used inside the request payload to let questions point to
   * groups that have not been persisted yet.
   */
  private async saveGroups(
    tryoutId: string,
    groups?: TryoutGroup[],
  ): Promise<Map<string, string>> {
    const groupIdByKey = new Map<string, string>();

    if (!groups || groups.length === 0) {
      return groupIdByKey;
    }

    const ordered = [...groups].sort(
      (a, b) => (a.orderNumber || 0) - (b.orderNumber || 0),
    );

    for (let index = 0; index < ordered.length; index++) {
      const group = ordered[index];
      const entity = TryoutGroupMapper.toPersistence({
        ...group,
        orderNumber: group.orderNumber || index + 1,
      });
      entity.tryout = { id: tryoutId } as TryoutEntity;

      const saved = await this.groupRepository.save(
        this.groupRepository.create(entity),
      );

      const keys = [(group as any).key, (group as any).id].filter(
        (k): k is string => typeof k === 'string' && k.length > 0,
      );
      keys.forEach(key => groupIdByKey.set(key, saved.id));
      // Also allow referring by position in the payload.
      groupIdByKey.set(String(index), saved.id);
    }

    return groupIdByKey;
  }

  private resolveQuestionGroupId(
    question: any,
    groupIdByKey: Map<string, string>,
  ): string | null {
    const rawId = question.groupId ?? question.group?.id ?? null;
    if (rawId) {
      return groupIdByKey.get(rawId) ?? rawId;
    }

    const key = question.groupKey;
    if (key && groupIdByKey.has(key)) {
      return groupIdByKey.get(key)!;
    }

    return null;
  }

  /**
   * Total possible points for a question: `correctPoint` for point based
   * questions, or the highest option weight for weight based ones.
   */
  private getQuestionMaxPoints(question: any): number {
    if (question.scoringType === 'weight') {
      const weights = (question.options ?? []).map(
        (option: any) => Number(option.weight) || 0,
      );
      return weights.length > 0 ? Math.max(...weights) : 0;
    }

    return Number(question.correctPoint) || 0;
  }

  private mapGroupsToPayload(groups?: TryoutGroup[]): TryoutGroup[] {
    return (groups ?? []).map(group => ({
      ...group,
      key: group.id,
    })) as TryoutGroup[];
  }

  /**
   * Guards against a passing grade that can never be reached. The maximum
   * value itself is intentionally not returned to the client.
   */
  private validatePassingGradesFromPayload(
    groups: TryoutGroup[] | undefined,
    questions: any[] | undefined,
    existingQuestions: any[] = [],
  ): void {
    if (!groups || groups.length === 0) {
      return;
    }

    const orderedGroups = [...groups].sort(
      (a, b) => (a.orderNumber || 0) - (b.orderNumber || 0),
    );

    // Identity used by questions to reference groups inside the payload.
    const identityOf = (group: TryoutGroup, index: number): string =>
      (group as any).key || group.id || String(index);

    const groupByIdentity = new Map<string, TryoutGroup>();
    orderedGroups.forEach((group, index) => {
      groupByIdentity.set(identityOf(group, index), group);
      // Questions already stored in DB reference groups by their real id.
      if (group.id) groupByIdentity.set(group.id, group);
    });

    const maxByIdentity = new Map<string, number>();

    // Questions already persisted keep counting towards the group maximum,
    // otherwise a groups-only PATCH could bypass the validation.
    for (const question of existingQuestions) {
      const groupId = question.group?.id ?? question.groupId ?? null;
      if (!groupId || !groupByIdentity.has(groupId)) continue;
      maxByIdentity.set(
        groupId,
        (maxByIdentity.get(groupId) ?? 0) + this.getQuestionMaxPoints(question),
      );
    }

    for (const question of questions ?? []) {
      const identity =
        question.groupKey ?? question.groupId ?? question.group?.id ?? null;

      if (!identity) {
        continue;
      }

      const match = groupByIdentity.has(identity)
        ? identity
        : orderedGroups[Number(identity)]
          ? identityOf(orderedGroups[Number(identity)], Number(identity))
          : null;

      if (!match) {
        continue;
      }

      maxByIdentity.set(
        match,
        (maxByIdentity.get(match) ?? 0) + this.getQuestionMaxPoints(question),
      );
    }

    groupByIdentity.forEach((group, identity) => {
      const maxPoints = maxByIdentity.get(identity);
      if (maxPoints === undefined) {
        return;
      }

      if (group.passingGrade > maxPoints) {
        throw ApiException.fail('passingGradeTooHigh', {
          groups: `Passing grade grup "${group.label}" melebihi total nilai soal grup ini.`,
        });
      }
    });
  }

  private async saveQuestions(
    tryoutId: string,
    questions: any[] | undefined,
    groupIdByKey: Map<string, string>,
  ): Promise<void> {
    if (!questions || questions.length === 0) {
      return;
    }

    const entities = questions.map((question, index) => {
      const entity = QuestionMapper.toPersistence({
        ...question,
        orderNumber: question.orderNumber || index + 1,
        groupId: this.resolveQuestionGroupId(question, groupIdByKey),
      });
      entity.tryout = { id: tryoutId } as TryoutEntity;
      return entity;
    });

    await this.tryoutRepository.manager.save(QuestionEntity, entities);
  }

  async findAllWithPagination({
    paginationOptions,
  }: {
    paginationOptions: IPaginationOptions;
  }): Promise<Tryout[]> {
    const entities = await this.tryoutRepository.find({
      skip: (paginationOptions.page - 1) * paginationOptions.limit,
      take: paginationOptions.limit,
      relations: {
        category: true,
        cover: true,
      },
    });

    return entities.map(entity => TryoutMapper.toDomain(entity));
  }

  async findById(id: Tryout['id']): Promise<NullableType<Tryout>> {
    const entity = await this.tryoutRepository.findOne({
      where: { id },
      relations: {
        category: true,
        cover: true,
        groups: true,
        questions: {
          group: true,
          options: {
            image: true,
          },
        },
      },
    });

    return entity ? TryoutMapper.toDomain(entity) : null;
  }

  async findByIdUser(
    id: Tryout['id'],
    userId: string,
  ): Promise<NullableType<Tryout>> {
    const query = this.tryoutRepository
      .createQueryBuilder('tryouts')
      .leftJoinAndSelect('tryouts.category', 'category')
      .leftJoinAndSelect('tryouts.cover', 'cover')
      // Aggregate ratings
      .leftJoin(
        qb =>
          qb
            .select('rateable_id')
            .addSelect('AVG(score)', 'avgScore')
            .addSelect('COUNT(id)', 'countScore')
            .from(RatingEntity, 'ratings')
            .where('rateable_type = :type', { type: 'tryouts' })
            .groupBy('rateable_id'),
        'ratings_agg',
        'ratings_agg.rateable_id = tryouts.id',
      )
      .addSelect('COALESCE(ratings_agg."avgScore", 0)', 'tryouts_ratingAverage')
      .addSelect('COALESCE(ratings_agg."countScore", 0)', 'tryouts_ratingCount')
      // Count questions using subquery for reliability
      .addSelect(
        subQuery =>
          subQuery
            .select('COUNT(q.id)', 'count')
            .from('questions', 'q')
            .where('q.tryout_id = tryouts.id'),
        'tryouts_questionCount',
      )
      .leftJoin(
        WishlistEntity,
        'wishlist',
        'wishlist.wishlistable_id = tryouts.id AND wishlist.wishlistable_type = :wType AND wishlist.user_id = :userId',
        { wType: 'tryouts', userId },
      )
      .addSelect(
        'CASE WHEN wishlist.id IS NOT NULL THEN true ELSE false END',
        'tryouts_isWishlist',
      )
      .andWhere('tryouts.id = :id', { id })
      .andWhere('tryouts.deletedAt IS NULL')
      .andWhere('category.isActive = :isActive', { isActive: true });

    const { entities, raw } = await query.getRawAndEntities();
    const entity = entities[0];

    if (entity) {
      const rawData = raw[0];
      // Manually map virtual columns from raw results
      entity.isWishlist =
        rawData.tryouts_isWishlist === true ||
        rawData.tryouts_isWishlist === 'true' ||
        rawData.tryouts_isWishlist === 1 ||
        rawData.tryouts_isWishlist === '1';
      entity.ratingAverage = Number(rawData.tryouts_ratingAverage || 0);
      entity.ratingCount = Number(rawData.tryouts_ratingCount || 0);
      entity.questionCount = Number(rawData.tryouts_questionCount || 0);
    }

    return entity ? TryoutMapper.toDomain(entity) : null;
  }

  async findByIds(ids: Tryout['id'][]): Promise<Tryout[]> {
    const entities = await this.tryoutRepository.find({
      where: { id: In(ids) },
      relations: {
        category: true,
        cover: true,
      },
    });

    return entities.map(entity => TryoutMapper.toDomain(entity));
  }

  async update(
    id: Tryout['id'],
    payload: Partial<Tryout>,
  ): Promise<Tryout | null> {
    const entity = await this.tryoutRepository.findOne({
      where: { id },
      relations: {
        groups: true,
        questions: {
          group: true,
          options: {
            image: true,
          },
          image: true,
          explanationImage: true,
        },
      },
    });

    if (!entity) {
      return null;
    }

    // 1. EXPLICITLY DELETE QUESTIONS IF PROVIDED IN PAYLOAD
    if (payload.deleteQuestionIds && payload.deleteQuestionIds.length > 0) {
      const questionsToDelete = entity.questions.filter(q =>
        payload.deleteQuestionIds?.includes(q.id),
      );

      if (questionsToDelete.length > 0) {
        await this.tryoutRepository.manager.remove(questionsToDelete);
        // Remove from the local entity array to keep it in sync
        entity.questions = entity.questions.filter(
          q => !payload.deleteQuestionIds?.includes(q.id),
        );
      }
    }

    // 2. SYNC OPTIONS WITHIN PROVIDED QUESTIONS
    // We only sync options for questions that are actually sent in the payload
    if (payload.questions) {
      for (const payloadQuestion of payload.questions) {
        if (payloadQuestion.id && payloadQuestion.options) {
          const existingQuestion = entity.questions.find(
            q => q.id === payloadQuestion.id,
          );
          if (existingQuestion && existingQuestion.options) {
            const payloadOptionIds = payloadQuestion.options
              .map(o => o.id)
              .filter(Boolean) as string[];

            const optionsToDelete = existingQuestion.options.filter(
              o => !payloadOptionIds.includes(o.id),
            );

            if (optionsToDelete.length > 0) {
              await this.tryoutRepository.manager.remove(optionsToDelete);
            }
          }
        }
      }
    }

    // 3. SYNC GROUPS (only when explicitly provided)
    let groupIdByKey = new Map<string, string>();
    if (payload.groups !== undefined) {
      this.validatePassingGradesFromPayload(
        payload.groups,
        payload.questions,
        (entity.questions || []).map(question => ({
          ...question,
          groupId: question.group?.id ?? null,
        })),
      );
      groupIdByKey = await this.syncGroups(entity, payload.groups);
    } else {
      // Keep existing assignments resolvable by id and by label.
      (entity.groups || []).forEach(group => {
        groupIdByKey.set(group.id, group.id);
        groupIdByKey.set(group.label, group.id);
      });
    }

    // 4. MERGE PAYLOAD INTO DOMAIN ENTITY
    const domainEntity = TryoutMapper.toDomain(entity);

    // Merge questions correctly (don't just overwrite)
    if (payload.questions) {
      const existingQuestions = domainEntity.questions || [];
      const updatedQuestions = [...existingQuestions];

      for (const pQ of payload.questions) {
        const hasGroupField =
          Object.prototype.hasOwnProperty.call(pQ, 'groupId') ||
          Object.prototype.hasOwnProperty.call(pQ, 'groupKey');
        const resolvedGroupId = hasGroupField
          ? this.resolveQuestionGroupId(pQ as any, groupIdByKey)
          : undefined;

        if (pQ.id) {
          const idx = updatedQuestions.findIndex(q => q.id === pQ.id);
          if (idx !== -1) {
            // Update existing question
            updatedQuestions[idx] = {
              ...updatedQuestions[idx],
              ...(pQ as any),
              ...(resolvedGroupId !== undefined
                ? { groupId: resolvedGroupId }
                : {}),
            };
          } else {
            // New question but with an ID (unlikely but possible)
            updatedQuestions.push({
              ...(pQ as any),
              ...(resolvedGroupId !== undefined
                ? { groupId: resolvedGroupId }
                : {}),
            } as any);
          }
        } else {
          // New question without ID
          updatedQuestions.push({
            ...(pQ as any),
            ...(resolvedGroupId !== undefined
              ? { groupId: resolvedGroupId }
              : {}),
          } as any);
        }
      }
      domainEntity.questions = updatedQuestions;
    }

    // Apply other payload fields, excluding questions/groups/deleteQuestionIds
    const otherPayload = { ...payload };
    delete (otherPayload as any).questions;
    delete (otherPayload as any).groups;
    delete (otherPayload as any).deleteQuestionIds;
    Object.assign(domainEntity, otherPayload);

    const updatedPersistence = TryoutMapper.toPersistence(domainEntity);
    updatedPersistence.id = id;

    // Questions and groups are persisted explicitly below. They must be
    // removed from the payload entirely (not set to []), otherwise TypeORM
    // treats an empty array as "detach all children" and nulls the FKs.
    delete (updatedPersistence as any).questions;
    delete (updatedPersistence as any).groups;

    // If category is provided by slug instead of UUID
    if (payload.category && payload.category.id) {
      if (!this.isUUID(payload.category.id)) {
        const category = await this.categoryRepository.findOne({
          where: { slug: payload.category.id },
        });
        if (category) {
          updatedPersistence.category = category;
        }
      }
    }

    if (payload.status) {
      updatedPersistence.status = payload.status;
    }

    if (payload.scheduledAt) {
      updatedPersistence.scheduledAt = new Date(payload.scheduledAt);
    }

    if (payload.publishedAt) {
      updatedPersistence.publishedAt = new Date(payload.publishedAt);
    }

    const updatedEntity = await this.tryoutRepository.save(
      this.tryoutRepository.create(updatedPersistence),
    );

    // Persist questions with their resolved group references.
    if (payload.questions) {
      const questionEntities = (domainEntity.questions || []).map(
        (question, index) => {
          const existing =
            question.id && payload.questions
              ? payload.questions.find(pQ => pQ.id === question.id)
              : undefined;
          const entityToSave = QuestionMapper.toPersistence({
            ...(question as any),
            ...(existing &&
            Object.prototype.hasOwnProperty.call(existing, 'groupId')
              ? { groupId: (question as any).groupId }
              : {}),
            orderNumber: question.orderNumber || index + 1,
          });
          entityToSave.tryout = { id: updatedEntity.id } as TryoutEntity;
          return entityToSave;
        },
      );

      await this.tryoutRepository.manager.save(
        QuestionEntity,
        questionEntities,
      );
    }

    // Reload the entity with relations
    const finalEntity = await this.tryoutRepository.findOne({
      where: { id: updatedEntity.id },
      relations: {
        category: true,
        cover: true,
        groups: true,
      },
    });

    return finalEntity ? TryoutMapper.toDomain(finalEntity) : null;
  }

  /**
   * Upsert groups for a tryout. Existing groups missing from the payload are
   * deleted only when they have no questions assigned.
   * Returns a map of groupKey/groupId -> groupId.
   */
  private async syncGroups(
    entity: TryoutEntity,
    groups: TryoutGroup[],
  ): Promise<Map<string, string>> {
    const groupIdByKey = new Map<string, string>();
    const existingGroups = entity.groups || [];
    const ordered = [...groups].sort(
      (a, b) => (a.orderNumber || 0) - (b.orderNumber || 0),
    );

    const keptIds = new Set<string>();

    for (const group of ordered) {
      if (group.id && existingGroups.some(g => g.id === group.id)) {
        keptIds.add(group.id);
      }
    }

    // Validate removals before writing anything so a rejected payload cannot
    // leave a half-applied group set behind.
    const removed = existingGroups.filter(g => !keptIds.has(g.id));
    for (const group of removed) {
      const used = await this.tryoutRepository.manager.count(QuestionEntity, {
        where: { group: { id: group.id } },
      });

      if (used > 0) {
        throw ApiException.fail('groupHasQuestions', {
          status: `Grup "${group.label}" masih memiliki ${used} soal. Pindahkan soal tersebut ke grup lain terlebih dahulu.`,
        });
      }
    }

    for (let index = 0; index < ordered.length; index++) {
      const group = ordered[index];
      const orderNumber = group.orderNumber || index + 1;

      const existing = group.id
        ? existingGroups.find(g => g.id === group.id)
        : undefined;

      if (existing) {
        existing.label = group.label;
        existing.orderNumber = orderNumber;
        existing.passingGrade = group.passingGrade;
        // Keep the FK explicit: the relation is not eager-loaded, so saving
        // without it would null out tryout_id.
        existing.tryout = { id: entity.id } as TryoutEntity;
        const saved = await this.groupRepository.save(existing);

        groupIdByKey.set(saved.id, saved.id);
        if ((group as any).key) {
          groupIdByKey.set((group as any).key, saved.id);
        }
        groupIdByKey.set(String(index), saved.id);
        continue;
      }

      const newGroup = TryoutGroupMapper.toPersistence({
        ...group,
        orderNumber,
      });
      newGroup.tryout = { id: entity.id } as TryoutEntity;
      const saved = await this.groupRepository.save(
        this.groupRepository.create(newGroup),
      );

      const keys = [(group as any).key, group.id].filter(
        (k): k is string => typeof k === 'string' && k.length > 0,
      );
      keys.forEach(key => groupIdByKey.set(key, saved.id));
      groupIdByKey.set(String(index), saved.id);
    }

    for (const group of removed) {
      await this.groupRepository.remove(group);
    }

    return groupIdByKey;
  }

  private isUUID(id: string): boolean {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    return uuidRegex.test(id);
  }

  async findAllAdmin({
    paginationOptions,
    search,
    status,
  }: {
    paginationOptions: IPaginationOptions;
    search?: string;
    status?: string;
  }): Promise<[(Tryout & { questionCount: number })[], number]> {
    const query = this.tryoutRepository
      .createQueryBuilder('tryouts')
      .leftJoinAndSelect('tryouts.category', 'category')
      .leftJoinAndSelect('tryouts.cover', 'cover')
      .leftJoinAndSelect('tryouts.groups', 'groups')
      .addSelect(
        subQuery =>
          subQuery
            .select('COUNT(q.id)', 'count')
            .from('questions', 'q')
            .where('q.tryout_id = tryouts.id'),
        'tryouts_questionCount',
      );

    if (search) {
      query.andWhere('tryouts.title ILIKE :search', { search: `%${search}%` });
    }

    if (status) {
      query.andWhere('tryouts.status = :status', { status });
    }

    query.andWhere('tryouts.deletedAt IS NULL');

    query
      .skip((paginationOptions.page - 1) * paginationOptions.limit)
      .take(paginationOptions.limit)
      .orderBy('tryouts.updatedAt', 'DESC');

    const { entities, raw } = await query.getRawAndEntities();
    const count = await query.getCount();

    return [
      entities.map((entity, index) => {
        const rawData = raw[index];
        entity.questionCount = Number(rawData.tryouts_questionCount || 0);
        return TryoutMapper.toDomain(entity);
      }) as (Tryout & {
        questionCount: number;
      })[],
      count,
    ];
  }

  async countByStatus(): Promise<Record<string, number>> {
    const counts = await this.tryoutRepository
      .createQueryBuilder('tryouts')
      .select('tryouts.status', 'status')
      .addSelect('COUNT(tryouts.id)', 'count')
      .groupBy('tryouts.status')
      .getRawMany();

    const result: Record<string, number> = {
      all: 0,
      draft: 0,
      scheduled: 0,
      published: 0,
      archived: 0,
    };

    let total = 0;
    counts.forEach(c => {
      const count = parseInt(c.count, 10);
      result[c.status] = count;
      total += count;
    });

    result.all = total;

    return result;
  }

  async findAllUser({
    paginationOptions,
    search,
    category,
    isWishlist,
    isRecommended,
    userId,
  }: {
    paginationOptions: IPaginationOptions;
    search?: string;
    category?: string;
    isWishlist?: boolean;
    isRecommended?: boolean;
    userId?: string;
  }): Promise<[Tryout[], number]> {
    const query = this.tryoutRepository
      .createQueryBuilder('tryouts')
      .leftJoinAndSelect('tryouts.category', 'category')
      .leftJoinAndSelect('tryouts.cover', 'cover')
      // Aggregate ratings
      .leftJoin(
        qb =>
          qb
            .select('rateable_id')
            .addSelect('AVG(score)', 'avgScore')
            .addSelect('COUNT(id)', 'countScore')
            .from(RatingEntity, 'ratings')
            .where('rateable_type = :type', { type: 'tryouts' })
            .groupBy('rateable_id'),
        'ratings_agg',
        'ratings_agg.rateable_id = tryouts.id',
      )
      .addSelect('COALESCE(ratings_agg."avgScore", 0)', 'tryouts_ratingAverage')
      .addSelect('COALESCE(ratings_agg."countScore", 0)', 'tryouts_ratingCount')
      // Count questions using subquery for reliability
      .addSelect(
        subQuery =>
          subQuery
            .select('COUNT(q.id)', 'count')
            .from('questions', 'q')
            .where('q.tryout_id = tryouts.id'),
        'tryouts_questionCount',
      );

    // Only published tryouts for users
    query.andWhere('tryouts.status = :status', { status: 'published' });
    query.andWhere('tryouts.deletedAt IS NULL');
    query.andWhere('category.isActive = :isActive', { isActive: true });

    if (search) {
      query.andWhere('tryouts.title ILIKE :search', { search: `%${search}%` });
    }

    if (category) {
      if (this.isUUID(category)) {
        query.andWhere('category.id = :category', { category });
      } else {
        query.andWhere('category.slug = :category', { category });
      }
    }

    if (isRecommended !== undefined) {
      query.andWhere('tryouts.isRecommended = :isRecommended', {
        isRecommended,
      });
    }

    if (userId) {
      // Join with wishlists if userId is provided to check status
      query.leftJoin(
        WishlistEntity,
        'wishlist',
        'wishlist.wishlistable_id = tryouts.id AND wishlist.wishlistable_type = :wType AND wishlist.user_id = :userId',
        { wType: 'tryouts', userId },
      );
      query.addSelect(
        'CASE WHEN wishlist.id IS NOT NULL THEN true ELSE false END',
        'tryouts_isWishlist',
      );

      if (isWishlist !== undefined) {
        if (isWishlist) {
          query.andWhere('wishlist.id IS NOT NULL');
        } else {
          query.andWhere('wishlist.id IS NULL');
        }
      }
    }

    query
      .skip((paginationOptions.page - 1) * paginationOptions.limit)
      .take(paginationOptions.limit)
      .orderBy('tryouts.publishedAt', 'DESC');

    const { entities, raw } = await query.getRawAndEntities();
    const count = await query.getCount();

    return [
      entities.map((entity, index) => {
        const rawData = raw[index];
        // Manually map virtual columns from raw results
        entity.isWishlist =
          rawData.tryouts_isWishlist === true ||
          rawData.tryouts_isWishlist === 'true' ||
          rawData.tryouts_isWishlist === 1 ||
          rawData.tryouts_isWishlist === '1';
        entity.ratingAverage = Number(rawData.tryouts_ratingAverage || 0);
        entity.ratingCount = Number(rawData.tryouts_ratingCount || 0);
        entity.questionCount = Number(rawData.tryouts_questionCount || 0);

        return TryoutMapper.toDomain(entity);
      }),
      count,
    ];
  }

  async remove(id: Tryout['id']): Promise<void> {
    await this.tryoutRepository.softDelete(id);
  }

  async countByCategory(categoryId: string): Promise<number> {
    return this.tryoutRepository.count({
      where: {
        category: {
          id: categoryId,
        },
      },
    });
  }

  async autoPublishScheduled(): Promise<number> {
    const result = await this.tryoutRepository
      .createQueryBuilder()
      .update(TryoutEntity)
      .set({
        status: TryoutStatusEnum.published as any,
        publishedAt: new Date(),
      })
      .where('status = :scheduled', { scheduled: TryoutStatusEnum.scheduled })
      .andWhere('scheduledAt <= :now', { now: new Date() })
      .execute();

    return result.affected ?? 0;
  }

  async globalSearch(query: string): Promise<Tryout[]> {
    const qb = this.tryoutRepository
      .createQueryBuilder('tryouts')
      .leftJoinAndSelect('tryouts.category', 'category')
      .leftJoinAndSelect('tryouts.cover', 'cover')
      .leftJoinAndSelect('tryouts.questions', 'questions')
      .andWhere('tryouts.status = :status', { status: 'published' })
      .andWhere(
        '(tryouts.title ILIKE :query OR questions.content ILIKE :query)',
        { query: `%${query}%` },
      )
      .andWhere('tryouts.deletedAt IS NULL')
      .andWhere('category.isActive = :isActive', { isActive: true })
      .loadRelationCountAndMap('tryouts.questionCount', 'tryouts.questions')
      .orderBy('tryouts.publishedAt', 'DESC');

    const entities = await qb.getMany();

    return entities.map(entity => TryoutMapper.toDomain(entity));
  }
}
