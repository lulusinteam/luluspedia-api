import { TryoutGroupEntity } from '../entities/tryout-group.entity';
import { TryoutGroup } from '../../../../domain/tryout-group';

export class TryoutGroupMapper {
  static toDomain(raw: TryoutGroupEntity): TryoutGroup {
    const domain = new TryoutGroup();
    domain.id = raw.id;
    domain.label = raw.label;
    domain.orderNumber = raw.orderNumber;
    domain.passingGrade = raw.passingGrade;
    domain.createdAt = raw.createdAt;
    domain.updatedAt = raw.updatedAt;
    return domain;
  }

  static toPersistence(domain: TryoutGroup): TryoutGroupEntity {
    const entity = new TryoutGroupEntity();
    if (domain.id) {
      entity.id = domain.id;
    }
    entity.label = domain.label;
    entity.orderNumber = domain.orderNumber;
    entity.passingGrade = domain.passingGrade;
    return entity;
  }
}
