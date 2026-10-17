import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { CreateClassDto, CreateClassOfferDto, CreateClassRequestDto, CreateOfferingDto } from '../src/classes/class-tuition.dto.js';
import { PatchOfferingDto } from '../src/offerings/offering.dto.js';

const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
describe('strict Tutor offering input', () => {
  it('preserves compatible published creation and permits explicit draft with its own levels', async () => {
    const body = { operationId: randomUUID(), disciplineId: randomUUID(), title: 'Toán 10', feePerSessionMinor: '250000', sessionMinutes: 45, formats: ['online'] };
    await expect(pipe.transform(body, { type: 'body', metatype: CreateOfferingDto })).resolves.toMatchObject(body);
    await expect(pipe.transform({ ...body, status: 'draft', educationLevelIds: [randomUUID()] }, { type: 'body', metatype: CreateOfferingDto })).resolves.toMatchObject({ status: 'draft' });
  });
  it.each([{ status: 'approved' }, { educationLevelIds: null }, { educationLevelIds: ['bad'] }, { educationLevelIds: Array(2).fill('11111111-1111-4111-8111-111111111111') }])('rejects invalid create extension %j', async extension => {
    await expect(pipe.transform({ operationId: randomUUID(), disciplineId: randomUUID(), title: 'Toán 10', feePerSessionMinor: '250000', sessionMinutes: 45, formats: ['online'], ...extension }, { type: 'body', metatype: CreateOfferingDto })).rejects.toMatchObject({ status: 400 });
  });
  it.each([{ feePerSessionMinor: '1' }, { status: 'active' }, { tutorId: randomUUID() }, { title: null }, { formats: [] }, { educationLevelIds: null }])('rejects unsafe patch %j', async body => {
    await expect(pipe.transform(body, { type: 'body', metatype: PatchOfferingDto })).rejects.toMatchObject({ status: 400 });
  });
});

describe('offering and class scheduling contracts', () => {
  const offering = { operationId: randomUUID(), disciplineId: randomUUID(), title: 'Math', feePerSessionMinor: '150000', sessionMinutes: 60, formats: ['online'] };
  const learnerClass = { ...offering, learningGoal: 'Practice algebra', format: 'online', formats: undefined, slots: [{ startsAt: '2030-10-15T18:30:00Z', endsAt: '2030-10-15T19:30:00Z' }] };

  it.each([60, 120, 75])('permits an offering-specific %i minute duration', async sessionMinutes => {
    await expect(pipe.transform({ ...offering, sessionMinutes }, { type: 'body', metatype: CreateOfferingDto })).resolves.toMatchObject({ sessionMinutes });
    await expect(pipe.transform({ sessionMinutes }, { type: 'body', metatype: PatchOfferingDto })).resolves.toMatchObject({ sessionMinutes });
  });

  it('accepts class education levels independently from Tutor profile levels', async () => {
    const { formats: _formats, ...body } = learnerClass;
    const educationLevelIds = [randomUUID(), randomUUID()];
    await expect(pipe.transform({ ...body, educationLevelIds }, { type: 'body', metatype: CreateClassDto })).resolves.toMatchObject({ educationLevelIds });
  });

  it.each([null, ['bad'], [randomUUID(), 'bad'], Array(2).fill('11111111-1111-4111-8111-111111111111'), Array.from({ length: 31 }, () => randomUUID())])('rejects invalid class education levels %j', async educationLevelIds => {
    const { formats: _formats, ...body } = learnerClass;
    await expect(pipe.transform({ ...body, educationLevelIds }, { type: 'body', metatype: CreateClassDto })).rejects.toMatchObject({ status: 400 });
  });

  it.each(['0', '-1', '1.5', '01', '1e5', ' 150000'])('rejects noncanonical tuition %s', async feePerSessionMinor => {
    await expect(pipe.transform({ ...offering, feePerSessionMinor }, { type: 'body', metatype: CreateOfferingDto })).rejects.toMatchObject({ status: 400 });
  });

  it('requires whole published-slot IDs and rejects client replacement schedules and tuition', async () => {
    const body = { operationId: randomUUID(), offeringId: randomUUID(), availabilitySlotIds: [randomUUID()], format: 'online' };
    await expect(pipe.transform(body, { type: 'body', metatype: CreateClassRequestDto })).resolves.toMatchObject(body);
    for (const extension of [{ slots: learnerClass.slots }, { feePerSessionMinor: '1' }, { availabilitySlotIds: [body.availabilitySlotIds[0], body.availabilitySlotIds[0]] }]) {
      await expect(pipe.transform({ ...body, ...extension }, { type: 'body', metatype: CreateClassRequestDto })).rejects.toMatchObject({ status: 400 });
    }
    const invitation = { ...body, sourceMessageId: randomUUID() };
    await expect(pipe.transform(invitation, { type: 'body', metatype: CreateClassOfferDto })).resolves.toMatchObject(invitation);
    await expect(pipe.transform({ ...invitation, slots: learnerClass.slots }, { type: 'body', metatype: CreateClassOfferDto })).rejects.toMatchObject({ status: 400 });
  });
});
