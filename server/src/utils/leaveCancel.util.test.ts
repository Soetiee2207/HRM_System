import test from 'node:test';
import assert from 'node:assert/strict';
import { cancelActiveLeaveRequestsForCells } from './leaveCancel.util';

test('cancelActiveLeaveRequestsForCells cancels matching APPROVED/PENDING leaves and refunds APPROVED NBG only', async () => {
  const workDate = new Date('2027-01-02T00:00:00.000Z');
  const updates: Array<{ id: string; data: Record<string, unknown> }> = [];
  const empIncrements: Array<{ id: string; amount: number }> = [];

  const fakeDb = {
    leaveRequest: {
      findMany: async () => [
        {
          id: 'lr-1',
          employeeId: 'emp-1',
          departmentId: 'dept-1',
          workDate,
          requestedShiftCode: 'NBG',
          status: 'APPROVED',
          compOffHours: 4,
          reason: 'Nghỉ bù',
        },
        {
          id: 'lr-2',
          employeeId: 'emp-1',
          departmentId: 'dept-1',
          workDate,
          requestedShiftCode: 'NP',
          status: 'PENDING_HR',
          compOffHours: null,
          reason: 'Xin nghỉ phép',
        },
        {
          id: 'lr-3',
          employeeId: 'emp-2',
          departmentId: 'dept-1',
          workDate,
          requestedShiftCode: 'NBG',
          status: 'PENDING_HR',
          compOffHours: 2,
          reason: 'NBG chưa duyệt',
        },
      ],
      update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
        updates.push({ id: args.where.id, data: args.data });
        return {};
      },
    },
    employee: {
      update: async (args: {
        where: { id: string };
        data: { compOffBalance: { increment: { toNumber?: () => number } | number } };
      }) => {
        empIncrements.push({
          id: args.where.id,
          amount: Number(args.data.compOffBalance.increment),
        });
        return {};
      },
    },
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cancelled = await cancelActiveLeaveRequestsForCells(
    fakeDb as any,
    [
      { employeeId: 'emp-1', workDate, newShiftCode: 'HC' },
      { employeeId: 'emp-2', workDate, newShiftCode: 'HC' },
    ],
    {
      cancelledById: 'admin-1',
      skipLeaveShiftMatch: true,
      notePrefix: 'Tự động hủy do đổi lịch sang HC',
    }
  );

  assert.equal(cancelled.length, 3);
  assert.equal(updates.length, 3);
  assert.equal(updates[0].data.status, 'CANCELLED');
  assert.equal(updates[1].data.status, 'CANCELLED');
  assert.equal(updates[2].data.status, 'CANCELLED');
  // Only APPROVED NBG (lr-1, 4h) should be refunded to emp-1; PENDING NBG (lr-3) must NOT be refunded
  assert.deepEqual(empIncrements, [{ id: 'emp-1', amount: 4 }]);
});

test('cancelActiveLeaveRequestsForCells skips records whose requestedShiftCode matches newShiftCode when requested', async () => {
  const workDate = new Date('2027-01-02T00:00:00.000Z');
  let updateCalled = false;

  const fakeDb = {
    leaveRequest: {
      findMany: async () => [
        {
          id: 'lr-nl',
          employeeId: 'emp-1',
          departmentId: 'dept-1',
          workDate,
          requestedShiftCode: 'NL',
          status: 'APPROVED',
          compOffHours: null,
          reason: 'Nghỉ lễ',
        },
      ],
      update: async () => {
        updateCalled = true;
        return {};
      },
    },
    employee: {
      update: async () => ({}),
    },
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cancelled = await cancelActiveLeaveRequestsForCells(
    fakeDb as any,
    [{ employeeId: 'emp-1', workDate, newShiftCode: 'NL' }],
    { skipLeaveShiftMatch: true }
  );

  assert.equal(cancelled.length, 0);
  assert.equal(updateCalled, false);
});

test('cancelActiveLeaveRequestsForCells replaces APPROVED NBG with a new NBG/leave and refunds previous hours when skipLeaveShiftMatch is false', async () => {
  const workDate = new Date('2027-01-05T00:00:00.000Z');
  const updates: Array<{ id: string; status: string }> = [];
  const empIncrements: Array<{ id: string; amount: number }> = [];

  const fakeDb = {
    leaveRequest: {
      findMany: async () => [
        {
          id: 'lr-nbg-old',
          employeeId: 'emp-9',
          departmentId: 'dept-1',
          workDate,
          requestedShiftCode: 'NBG',
          status: 'APPROVED',
          compOffHours: 6,
          reason: 'NBG cũ',
        },
      ],
      update: async (args: { where: { id: string }; data: { status: string } }) => {
        updates.push({ id: args.where.id, status: args.data.status });
        return {};
      },
    },
    employee: {
      update: async (args: {
        where: { id: string };
        data: { compOffBalance: { increment: { toNumber?: () => number } | number } };
      }) => {
        empIncrements.push({
          id: args.where.id,
          amount: Number(args.data.compOffBalance.increment),
        });
        return {};
      },
    },
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cancelled = await cancelActiveLeaveRequestsForCells(
    fakeDb as any,
    [{ employeeId: 'emp-9', workDate, newShiftCode: 'NBG' }],
    {
      cancelledById: 'mgr-1',
      notePrefix: 'Thay thế bởi đơn nghỉ NBG',
    }
  );

  assert.equal(cancelled.length, 1);
  assert.equal(cancelled[0].refundedCompOffHours, 6);
  assert.deepEqual(updates, [{ id: 'lr-nbg-old', status: 'CANCELLED' }]);
  assert.deepEqual(empIncrements, [{ id: 'emp-9', amount: 6 }]);
});
