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
import { IDatasource } from '@/d.ts/datasource';
import { generateUniqKey } from '@/util/utils';
import { action, observable, runInAction } from 'mobx';

const INTERVAL_TIME = 2000;
/** 单 id 连续 TESTING 的最大轮询次数；间隔 2s，约 60s 后停止死循环 */
export const MAX_TESTING_POLL_COUNT = 30;

type StatusPayload = {
  errorCode: string;
  errorMessage: string;
  status: any;
  type: any;
};

export class DataSourceStatusStore {
  @observable.shallow
  public statusMap: Map<IDatasource['id'], StatusPayload> = new Map();

  private queue: Set<IDatasource['id']> = new Set();

  private testingPollCount: Map<IDatasource['id'], number> = new Map();

  private _timer: any = null;

  private status: 'running' | 'stop' = 'stop';

  private markUnknownAndDequeue(
    id: IDatasource['id'],
    fallback?: StatusPayload
  ) {
    this.queue.delete(id);
    this.testingPollCount.delete(id);
    const prev = fallback || this.statusMap.get(id);
    this.statusMap.set(id, {
      errorCode: prev?.errorCode || '',
      errorMessage: prev?.errorMessage || '',
      status: IConnectionStatus.UNKNOWN,
      type: prev?.type
    });
  }

  private isEmptyStatusResult(data: unknown): boolean {
    if (data == null) {
      return true;
    }
    if (typeof data !== 'object') {
      return true;
    }
    return Object.keys(data as object).length === 0;
  }

  private failCloseRequestedIds(requestedIds: IDatasource['id'][]) {
    runInAction(() => {
      requestedIds.forEach((id) => {
        this.markUnknownAndDequeue(id);
      });
      this.statusMap = new Map(this.statusMap);
    });
  }

  private async fetchStatus() {
    if (!this.queue.size || this.status === 'stop') {
      this.status = 'stop';
      return;
    }
    const requestedIds = Array.from(this.queue);
    let data: Awaited<ReturnType<typeof batchTest>>;
    try {
      data = await batchTest(requestedIds);
    } catch (e) {
      this.failCloseRequestedIds(requestedIds);
      this.status = 'stop';
      return;
    }
    if (this.isEmptyStatusResult(data)) {
      // 状态接口失败或空结果：不得只停轮询却让已 TESTING 项继续旋转
      this.failCloseRequestedIds(requestedIds);
      this.status = 'stop';
      return;
    }
    const returnedIds = new Set(
      Object.keys(data).map((key) => parseInt(key, 10))
    );
    runInAction(() => {
      requestedIds.forEach((id) => {
        if (!returnedIds.has(id)) {
          this.markUnknownAndDequeue(id);
        }
      });
      Object.entries(data).forEach(([key, value]) => {
        const id = parseInt(key);
        this.statusMap.set(id, value);
        if (value.status !== IConnectionStatus.TESTING) {
          this.queue.delete(id);
          this.testingPollCount.delete(id);
          return;
        }
        const pollCount = (this.testingPollCount.get(id) || 0) + 1;
        this.testingPollCount.set(id, pollCount);
        if (pollCount >= MAX_TESTING_POLL_COUNT) {
          this.markUnknownAndDequeue(id, value);
        }
      });
      this.statusMap = new Map(this.statusMap);
    });
    if (this.queue.size) {
      this._timer = setTimeout(() => {
        this.fetchStatus();
      }, INTERVAL_TIME);
    } else {
      this.status = 'stop';
    }
  }

  public asyncUpdateStatus(ids: IDatasource['id'][]) {
    ids?.forEach((id) => {
      const alreadyQueued = this.queue.has(id);
      this.queue.add(id);
      // 仅首次入队重置连续 TESTING 计数；库列表刷新重入队不得清零
      if (!alreadyQueued) {
        this.testingPollCount.delete(id);
      }
    });
    if (this.status === 'stop') {
      this.status = 'running';
      this.fetchStatus();
    }
  }

  public reset() {
    this.status = 'stop';
    this.statusMap = new Map();
    this.queue = new Set();
    this.testingPollCount = new Map();
    if (this._timer) {
      clearTimeout(this._timer);
    }
    this._timer = null;
  }

  public refresh() {
    const ids = Array.from(this.statusMap.keys());
    ids.forEach((id) => {
      this.testingPollCount.delete(id);
    });
    this.asyncUpdateStatus(ids);
  }
}

export default new DataSourceStatusStore();
