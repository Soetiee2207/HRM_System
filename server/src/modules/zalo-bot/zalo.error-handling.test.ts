import test from 'node:test';
import assert from 'node:assert/strict';
import { Errors } from '../../utils/errors';
import {
  classifyZaloCommandError,
  GENERIC_ZALO_ERROR_MESSAGE,
} from './zalo.processor';

test('classifyZaloCommandError preserves Vietnamese business validation messages', () => {
  const err = Errors.validation(
    'Mỗi tuần mỗi nhân sự chỉ được tối đa 1 ngày Nghỉ tuần (NT = 1, 1/2 NT = 0.5).'
  );
  const classified = classifyZaloCommandError(err);

  assert.equal(classified.isBusinessError, true);
  assert.equal(classified.userMessage, err.message);
  assert.match(classified.logDetail, /VALIDATION_ERROR/);
  assert.match(classified.logDetail, /Nghỉ tuần/);
});

test('classifyZaloCommandError hides Prisma/DB technical errors from Zalo reply and keeps details for bot log', () => {
  const prismaErr = Object.assign(
    new Error(
      'Invalid `prisma.leaveRequest.create()` invocation:\n\nThe column `leave_requests.external_sync_id` does not exist in the current database.'
    ),
    { name: 'PrismaClientKnownRequestError', code: 'P2022' }
  );

  const classified = classifyZaloCommandError(prismaErr);

  assert.equal(classified.isBusinessError, false);
  assert.equal(classified.userMessage, GENERIC_ZALO_ERROR_MESSAGE);
  assert.doesNotMatch(classified.userMessage, /prisma|column|invocation|external_sync_id/i);
  assert.match(classified.logDetail, /PrismaClientKnownRequestError/);
  assert.match(classified.logDetail, /P2022/);
  assert.match(classified.logDetail, /leave_requests\.external_sync_id/);
  assert.doesNotMatch(classified.logDetail, /\n/);
});

test('classifyZaloCommandError handles unknown runtime errors safely and truncates oversized logs', () => {
  const hugeErr = new Error(`DB boom ${'x'.repeat(2000)}`);
  const classified = classifyZaloCommandError(hugeErr);

  assert.equal(classified.isBusinessError, false);
  assert.equal(classified.userMessage, GENERIC_ZALO_ERROR_MESSAGE);
  assert.ok(classified.logDetail.length <= 1000);

  const strClassified = classifyZaloCommandError('raw socket hang up');
  assert.equal(strClassified.isBusinessError, false);
  assert.equal(strClassified.userMessage, GENERIC_ZALO_ERROR_MESSAGE);
  assert.equal(strClassified.logDetail, 'raw socket hang up');
});
