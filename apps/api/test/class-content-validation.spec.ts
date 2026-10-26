import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { describe,expect,it } from 'vitest';
import { CreateClassDto,CreateOfferingDto } from '../src/classes/class-tuition.dto.js';
describe('Meaningful class content at API boundary',()=>{
  it('rejects blank required class/offering titles and learning goals',()=>{
    const base={operationId:randomUUID(),disciplineId:randomUUID(),title:'Valid title',learningGoal:'Valid goal',
      feePerSessionMinor:'200000',sessionMinutes:45,format:'online',schedule:{timezone:'Asia/Ho_Chi_Minh',slots:[{weekday:2,startsAt:'10:00'}]}};
    expect(validateSync(plainToInstance(CreateClassDto,base))).toEqual([]);
    for(const field of ['title','learningGoal'])expect(validateSync(plainToInstance(CreateClassDto,{...base,[field]:'  \t  '}))
      .some(error=>error.property===field)).toBe(true);
    expect(validateSync(plainToInstance(CreateOfferingDto,{operationId:base.operationId,disciplineId:base.disciplineId,
      title:'   ',feePerSessionMinor:'200000',sessionMinutes:45,formats:['online']})).some(error=>error.property==='title')).toBe(true);
  });
});
