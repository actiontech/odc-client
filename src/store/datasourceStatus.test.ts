/*
 * Copyright 2023 OceanBase
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { batchTest } from '@/common/network/connection';
import { IConnectionStatus } from '@/d.ts';
import {
  DataSourceStatusStore,
  MAX_TESTING_POLL_COUNT
} from './datasourceStatus';

jest.mock('@/common/network/connection', () => ({
  batchTest: jest.fn()
}));

const mockedBatchTest = batchTest as jest.MockedFunction<typeof batchTest>;

const POLL_INTERVAL_MS = 2000;

function statusOf(status: IConnectionStatus) {
  return {
    errorCode: '',
    errorMessage: '',
    status,
    type: 'MySQL'
  };
}

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
}

describe('DataSourceStatusStore poll cleanup', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockedBatchTest.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('dequeues requested ids missing from batchTest response immediately', async () => {
    const store = new DataSourceStatusStore();
    mockedBatchTest
      .mockResolvedValueOnce({
        1: statusOf(IConnectionStatus.TESTING)
      })
      .mockResolvedValue({
        1: statusOf(IConnectionStatus.ACTIVE)
      });

    store.asyncUpdateStatus([1, 2]);
    await flushPromises();

    expect(mockedBatchTest).toHaveBeenNthCalledWith(1, [1, 2]);
    expect(store.statusMap.get(2)?.status).toBe(IConnectionStatus.UNKNOWN);

    jest.advanceTimersByTime(POLL_INTERVAL_MS);
    await flushPromises();

    expect(mockedBatchTest).toHaveBeenNthCalledWith(2, [1]);
    expect(mockedBatchTest.mock.calls[1][0]).not.toContain(2);
    expect(store.statusMap.get(1)?.status).toBe(IConnectionStatus.ACTIVE);

    store.reset();
  });

  it('stops infinite polling after consecutive TESTING hits the cap', async () => {
    const store = new DataSourceStatusStore();
    mockedBatchTest.mockResolvedValue({
      9: statusOf(IConnectionStatus.TESTING)
    });

    store.asyncUpdateStatus([9]);
    await flushPromises();

    for (let i = 1; i < MAX_TESTING_POLL_COUNT; i += 1) {
      jest.advanceTimersByTime(POLL_INTERVAL_MS);
      await flushPromises();
    }

    expect(mockedBatchTest).toHaveBeenCalledTimes(MAX_TESTING_POLL_COUNT);
    expect(store.statusMap.get(9)?.status).toBe(IConnectionStatus.UNKNOWN);

    jest.advanceTimersByTime(POLL_INTERVAL_MS * 5);
    await flushPromises();

    expect(mockedBatchTest).toHaveBeenCalledTimes(MAX_TESTING_POLL_COUNT);

    store.reset();
  });

  it('lets a reachable datasource reach ACTIVE within the poll window', async () => {
    const store = new DataSourceStatusStore();
    mockedBatchTest
      .mockResolvedValueOnce({
        3: statusOf(IConnectionStatus.TESTING)
      })
      .mockResolvedValueOnce({
        3: statusOf(IConnectionStatus.ACTIVE)
      });

    store.asyncUpdateStatus([3]);
    await flushPromises();

    expect(store.statusMap.get(3)?.status).toBe(IConnectionStatus.TESTING);

    jest.advanceTimersByTime(POLL_INTERVAL_MS);
    await flushPromises();

    expect(store.statusMap.get(3)?.status).toBe(IConnectionStatus.ACTIVE);
    expect(mockedBatchTest).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(POLL_INTERVAL_MS * 3);
    await flushPromises();

    expect(mockedBatchTest).toHaveBeenCalledTimes(2);

    store.reset();
  });

  it('does not reset consecutive TESTING count when the same ids are re-enqueued', async () => {
    const store = new DataSourceStatusStore();
    mockedBatchTest.mockResolvedValue({
      9: statusOf(IConnectionStatus.TESTING)
    });

    store.asyncUpdateStatus([9]);
    await flushPromises();

    const midPollCount = 10;
    for (let i = 1; i < midPollCount; i += 1) {
      jest.advanceTimersByTime(POLL_INTERVAL_MS);
      await flushPromises();
    }
    expect(mockedBatchTest).toHaveBeenCalledTimes(midPollCount);

    store.asyncUpdateStatus([9]);
    await flushPromises();

    for (let i = midPollCount; i < MAX_TESTING_POLL_COUNT; i += 1) {
      jest.advanceTimersByTime(POLL_INTERVAL_MS);
      await flushPromises();
    }

    expect(mockedBatchTest).toHaveBeenCalledTimes(MAX_TESTING_POLL_COUNT);
    expect(store.statusMap.get(9)?.status).toBe(IConnectionStatus.UNKNOWN);

    jest.advanceTimersByTime(POLL_INTERVAL_MS * 5);
    await flushPromises();

    expect(mockedBatchTest).toHaveBeenCalledTimes(MAX_TESTING_POLL_COUNT);

    store.reset();
  });

  it('still stops after store rebuild simulating page reload', async () => {
    mockedBatchTest.mockResolvedValue({
      9: statusOf(IConnectionStatus.TESTING)
    });

    const firstStore = new DataSourceStatusStore();
    firstStore.asyncUpdateStatus([9]);
    await flushPromises();
    firstStore.reset();

    const rebuiltStore = new DataSourceStatusStore();
    rebuiltStore.asyncUpdateStatus([9]);
    await flushPromises();

    for (let i = 1; i < MAX_TESTING_POLL_COUNT; i += 1) {
      jest.advanceTimersByTime(POLL_INTERVAL_MS);
      await flushPromises();
    }

    expect(mockedBatchTest).toHaveBeenCalledTimes(MAX_TESTING_POLL_COUNT + 1);
    expect(rebuiltStore.statusMap.get(9)?.status).toBe(
      IConnectionStatus.UNKNOWN
    );

    jest.advanceTimersByTime(POLL_INTERVAL_MS * 5);
    await flushPromises();

    expect(mockedBatchTest).toHaveBeenCalledTimes(MAX_TESTING_POLL_COUNT + 1);

    rebuiltStore.reset();
  });

  it('leaves TESTING after batchTest returns null', async () => {
    const store = new DataSourceStatusStore();
    mockedBatchTest
      .mockResolvedValueOnce({
        7: statusOf(IConnectionStatus.TESTING)
      })
      .mockResolvedValueOnce(null as any);

    store.asyncUpdateStatus([7]);
    await flushPromises();
    expect(store.statusMap.get(7)?.status).toBe(IConnectionStatus.TESTING);

    jest.advanceTimersByTime(POLL_INTERVAL_MS);
    await flushPromises();

    expect(store.statusMap.get(7)?.status).toBe(IConnectionStatus.UNKNOWN);
    expect(store.statusMap.get(7)?.status).not.toBe(IConnectionStatus.TESTING);

    jest.advanceTimersByTime(POLL_INTERVAL_MS * 5);
    await flushPromises();
    expect(mockedBatchTest).toHaveBeenCalledTimes(2);

    store.reset();
  });

  it('leaves TESTING after batchTest returns an empty result', async () => {
    const store = new DataSourceStatusStore();
    mockedBatchTest
      .mockResolvedValueOnce({
        8: statusOf(IConnectionStatus.TESTING)
      })
      .mockResolvedValueOnce({});

    store.asyncUpdateStatus([8]);
    await flushPromises();
    expect(store.statusMap.get(8)?.status).toBe(IConnectionStatus.TESTING);

    jest.advanceTimersByTime(POLL_INTERVAL_MS);
    await flushPromises();

    expect(store.statusMap.get(8)?.status).toBe(IConnectionStatus.UNKNOWN);
    expect(store.statusMap.get(8)?.status).not.toBe(IConnectionStatus.TESTING);

    jest.advanceTimersByTime(POLL_INTERVAL_MS * 5);
    await flushPromises();
    expect(mockedBatchTest).toHaveBeenCalledTimes(2);

    store.reset();
  });

  it('leaves TESTING after batchTest throws', async () => {
    const store = new DataSourceStatusStore();
    mockedBatchTest
      .mockResolvedValueOnce({
        6: statusOf(IConnectionStatus.TESTING)
      })
      .mockRejectedValueOnce(new Error('status request failed'));

    store.asyncUpdateStatus([6]);
    await flushPromises();
    expect(store.statusMap.get(6)?.status).toBe(IConnectionStatus.TESTING);

    jest.advanceTimersByTime(POLL_INTERVAL_MS);
    await flushPromises();

    expect(store.statusMap.get(6)?.status).toBe(IConnectionStatus.UNKNOWN);
    expect(store.statusMap.get(6)?.status).not.toBe(IConnectionStatus.TESTING);

    jest.advanceTimersByTime(POLL_INTERVAL_MS * 5);
    await flushPromises();
    expect(mockedBatchTest).toHaveBeenCalledTimes(2);

    store.reset();
  });

  it('keeps ACTIVE after list refresh then batchTest returns null', async () => {
    const store = new DataSourceStatusStore();
    mockedBatchTest
      .mockResolvedValueOnce({
        4: statusOf(IConnectionStatus.ACTIVE)
      })
      .mockResolvedValueOnce(null as any);

    store.asyncUpdateStatus([4]);
    await flushPromises();
    expect(store.statusMap.get(4)?.status).toBe(IConnectionStatus.ACTIVE);

    store.asyncUpdateStatus([4]);
    await flushPromises();

    expect(store.statusMap.get(4)?.status).toBe(IConnectionStatus.ACTIVE);
    expect(store.statusMap.get(4)?.status).not.toBe(IConnectionStatus.UNKNOWN);

    jest.advanceTimersByTime(POLL_INTERVAL_MS * 5);
    await flushPromises();
    expect(mockedBatchTest).toHaveBeenCalledTimes(2);

    store.reset();
  });

  it('keeps INACTIVE after list refresh then batchTest returns empty result', async () => {
    const store = new DataSourceStatusStore();
    mockedBatchTest
      .mockResolvedValueOnce({
        5: statusOf(IConnectionStatus.INACTIVE)
      })
      .mockResolvedValueOnce({});

    store.asyncUpdateStatus([5]);
    await flushPromises();
    expect(store.statusMap.get(5)?.status).toBe(IConnectionStatus.INACTIVE);

    store.asyncUpdateStatus([5]);
    await flushPromises();

    expect(store.statusMap.get(5)?.status).toBe(IConnectionStatus.INACTIVE);
    expect(store.statusMap.get(5)?.status).not.toBe(IConnectionStatus.UNKNOWN);

    jest.advanceTimersByTime(POLL_INTERVAL_MS * 5);
    await flushPromises();
    expect(mockedBatchTest).toHaveBeenCalledTimes(2);

    store.reset();
  });

  it('keeps ACTIVE after list refresh then batchTest throws', async () => {
    const store = new DataSourceStatusStore();
    mockedBatchTest
      .mockResolvedValueOnce({
        14: statusOf(IConnectionStatus.ACTIVE)
      })
      .mockRejectedValueOnce(new Error('status request failed'));

    store.asyncUpdateStatus([14]);
    await flushPromises();
    expect(store.statusMap.get(14)?.status).toBe(IConnectionStatus.ACTIVE);

    store.asyncUpdateStatus([14]);
    await flushPromises();

    expect(store.statusMap.get(14)?.status).toBe(IConnectionStatus.ACTIVE);
    expect(store.statusMap.get(14)?.status).not.toBe(IConnectionStatus.UNKNOWN);

    jest.advanceTimersByTime(POLL_INTERVAL_MS * 5);
    await flushPromises();
    expect(mockedBatchTest).toHaveBeenCalledTimes(2);

    store.reset();
  });

  it('continues bounded polling for TESTING ids enqueued while batchTest is in flight', async () => {
    const store = new DataSourceStatusStore();
    let resolveInFlight: (value: unknown) => void = () => undefined;
    const inFlight = new Promise((resolve) => {
      resolveInFlight = resolve;
    });
    mockedBatchTest
      .mockResolvedValueOnce({
        11: statusOf(IConnectionStatus.TESTING)
      })
      .mockImplementationOnce(() => inFlight as any)
      .mockResolvedValue({
        12: statusOf(IConnectionStatus.TESTING)
      });

    store.asyncUpdateStatus([11]);
    await flushPromises();
    expect(store.statusMap.get(11)?.status).toBe(IConnectionStatus.TESTING);

    jest.advanceTimersByTime(POLL_INTERVAL_MS);
    await flushPromises();
    expect(mockedBatchTest).toHaveBeenCalledTimes(2);

    store.statusMap.set(12, statusOf(IConnectionStatus.TESTING));
    store.asyncUpdateStatus([12]);

    resolveInFlight(null);
    await flushPromises();

    expect(store.statusMap.get(11)?.status).toBe(IConnectionStatus.UNKNOWN);
    expect(store.statusMap.get(12)?.status).toBe(IConnectionStatus.TESTING);

    jest.advanceTimersByTime(POLL_INTERVAL_MS);
    await flushPromises();

    expect(mockedBatchTest.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(mockedBatchTest).toHaveBeenNthCalledWith(3, [12]);
    expect(store.statusMap.get(12)?.status).toBe(IConnectionStatus.TESTING);

    for (let i = 1; i < MAX_TESTING_POLL_COUNT; i += 1) {
      jest.advanceTimersByTime(POLL_INTERVAL_MS);
      await flushPromises();
    }

    expect(store.statusMap.get(12)?.status).toBe(IConnectionStatus.UNKNOWN);
    expect(store.statusMap.get(12)?.status).not.toBe(IConnectionStatus.TESTING);

    const callsAfterCap = mockedBatchTest.mock.calls.length;
    jest.advanceTimersByTime(POLL_INTERVAL_MS * 5);
    await flushPromises();
    expect(mockedBatchTest).toHaveBeenCalledTimes(callsAfterCap);

    store.reset();
  });
});
