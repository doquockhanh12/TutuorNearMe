import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LearnersService } from './learners.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const ADDRESS_ID = '33333333-3333-4333-8333-333333333333';

type ProfileRecord = {
  id: string;
  role: string;
  status: string;
  display_name: string;
  default_address_id: string | null;
};

type UpdateData = {
  display_name?: string;
  default_address_id?: string;
};

function createHarness() {
  const record: ProfileRecord = {
    id: USER_ID,
    role: 'learner',
    status: 'active',
    display_name: 'Người học',
    default_address_id: null,
  };

  const $queryRaw = vi.fn(async () => [
    { id: record.id, role: record.role, status: record.status },
  ]);
  const findUniqueOrThrow = vi.fn(async () => ({
    default_address_id: record.default_address_id,
  }));
  const update = vi.fn(async (args: { where: { id: string }; data: UpdateData }) => {
    if (args.data.display_name !== undefined) {
      record.display_name = args.data.display_name;
    }
    if (args.data.default_address_id !== undefined) {
      record.default_address_id = args.data.default_address_id;
    }
    return { id: record.id };
  });
  const findAddress = vi.fn(async (): Promise<{ address_line: string } | null> => null);
  const createAddress = vi.fn(async () => ({ id: ADDRESS_ID }));
  const findProfile = vi.fn(async (args: { where: { id: string; role: string } }) =>
    args.where.id === record.id && args.where.role === record.role
      ? { ...record, user_addresses: record.default_address_id ? [{id: record.default_address_id, label: null, address_line: "Synthetic"}] : [] }
      : null,
  );

  const updateAccountType = vi.fn().mockResolvedValue({ count: 1 });
  const tx = {
    learner_profiles: { updateMany: updateAccountType },
    $queryRaw,
    public_users: { findUniqueOrThrow, update },
    user_addresses: { findFirst: findAddress, create: createAddress },
  };
  const $transaction = vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) =>
    callback(tx),
  );
  const prisma = {
    public_users: { findFirst: findProfile },
    $transaction,
  } as unknown as PrismaService;

  return {
    service: new LearnersService(prisma),
    record,
    mocks: {
      $queryRaw,
      updateAccountType,
      findUniqueOrThrow,
      update,
      findAddress,
      createAddress,
      findProfile,
      $transaction,
    },
  };
}

describe('LearnersService', () => {
  let h: ReturnType<typeof createHarness>;
  beforeEach(() => { h = createHarness(); });

  it('GET only reads the authenticated learner profile', async () => {
    const result = await h.service.getOwnProfile(USER_ID);
    expect(result.id).toBe(USER_ID);
    expect(h.mocks.findProfile).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: USER_ID, role: 'learner' },
    }));
  });

  it('GET returns 404 for an unknown learner', async () => {
    await expect(h.service.getOwnProfile(OTHER_ID)).rejects.toMatchObject({ status: 404 });
  });

  it('updates the learner or parent label without changing role or adding guardian records', async () => {
    await h.service.updateOwnProfile(USER_ID, { accountType: 'parent' });
    expect(h.mocks.updateAccountType).toHaveBeenCalledWith({ where: { user_id: USER_ID }, data: { account_type: 'parent' } });
    expect(h.record.role).toBe('learner');
  });
  it('rejects invalid account types and absent learner profile', async () => {
    await expect(h.service.updateOwnProfile(USER_ID, { accountType: 'admin' } as never)).rejects.toMatchObject({ status: 400 });
    h.mocks.updateAccountType.mockResolvedValue({ count: 0 });
    await expect(h.service.updateOwnProfile(USER_ID, { accountType: 'parent' })).rejects.toMatchObject({ status: 404 });
    expect(h.mocks.update).not.toHaveBeenCalled();
  });

  it('rejects a PATCH without editable fields', async () => {
    await expect(h.service.updateOwnProfile(USER_ID, {}))
      .rejects.toMatchObject({ status: 400 });
    expect(h.mocks.$transaction).not.toHaveBeenCalled();
  });

  it('rejects whitespace-only values before DB calls', async () => {
    await expect(h.service.updateOwnProfile(USER_ID, { displayName: '   ' }))
      .rejects.toMatchObject({ status: 400 });
    await expect(h.service.updateOwnProfile(USER_ID, { addressLine: '   ' }))
      .rejects.toMatchObject({ status: 400 });
    expect(h.mocks.$transaction).not.toHaveBeenCalled();
  });

  it('normalizes the display name and does not create an address', async () => {
    const result = await h.service.updateOwnProfile(USER_ID, {
      displayName: '  Tên   mới  ',
    });
    expect(result.display_name).toBe('Tên mới');
    expect(h.mocks.createAddress).not.toHaveBeenCalled();
    expect(h.mocks.update).toHaveBeenCalledWith({
      where: { id: USER_ID },
      data: { display_name: 'Tên mới' },
      select: { id: true },
    });
  });

  it('creates an owned address and updates default_address_id', async () => {
    await h.service.updateOwnProfile(USER_ID, {
      addressLine: '  123   Nguyễn Trãi  ',
    });
    expect(h.mocks.createAddress).toHaveBeenCalledWith({
      data: { user_id: USER_ID, label: 'Home', address_line: '123 Nguyễn Trãi' },
      select: { id: true },
    });
    expect(h.mocks.update).toHaveBeenCalledWith({
      where: { id: USER_ID },
      data: { default_address_id: ADDRESS_ID },
      select: { id: true },
    });
  });

  it('does not create a duplicate if the current owned address matches', async () => {
    h.record.default_address_id = ADDRESS_ID;
    h.mocks.findAddress.mockResolvedValue({ address_line: '123 Nguyễn Trãi' });
    await h.service.updateOwnProfile(USER_ID, { addressLine: '123 Nguyễn Trãi' });
    expect(h.mocks.findAddress).toHaveBeenCalledWith({
      where: { id: ADDRESS_ID, user_id: USER_ID },
      select: { address_line: true },
    });
    expect(h.mocks.createAddress).not.toHaveBeenCalled();
    expect(h.mocks.update).toHaveBeenCalledWith({
      where: { id: USER_ID },
      data: {},
      select: { id: true },
    });
  });

  it('rejects suspended learners without writing', async () => {
    h.record.status = 'suspended';
    await expect(h.service.updateOwnProfile(USER_ID, { displayName: 'Tên mới' }))
      .rejects.toMatchObject({ status: 403 });
    expect(h.mocks.update).not.toHaveBeenCalled();
  });

  it('rejects non-learner roles without writing', async () => {
    h.record.role = 'tutor';
    await expect(h.service.updateOwnProfile(USER_ID, { displayName: 'Tên mới' }))
      .rejects.toMatchObject({ status: 404 });
    expect(h.mocks.update).not.toHaveBeenCalled();
  });

  it('does not update the user when address creation fails', async () => {
    h.mocks.createAddress.mockRejectedValue(new Error('DB failed'));
    await expect(h.service.updateOwnProfile(USER_ID, { addressLine: '123 Nguyễn Trãi' }))
      .rejects.toThrow('DB failed');
    expect(h.mocks.update).not.toHaveBeenCalled();
  });
});
