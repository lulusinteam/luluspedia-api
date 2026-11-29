import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { EntityRelationalHelper } from '../../../../../../utils/relational-entity-helper';
import { TryoutEntity } from '../../../../../tryouts/infrastructure/persistence/relational/entities/tryout.entity';

@Entity({
  name: 'tryout_groups',
})
export class TryoutGroupEntity extends EntityRelationalHelper {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => TryoutEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tryout_id' })
  tryout: TryoutEntity;

  @Column({ type: String })
  label: string;

  @Column({ type: 'int', name: 'order_number', default: 1 })
  orderNumber: number;

  @Column({ type: 'int', name: 'passing_grade', default: 0 })
  passingGrade: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
