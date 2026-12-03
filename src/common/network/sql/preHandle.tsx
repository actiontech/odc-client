import { ISQLLintReuslt } from '@/component/SQLLintResult/type';
import modal from '@/store/modal';
import sessionManager from '@/store/sessionManager';
import { IRule } from '@/d.ts/rule';
import { IUnauthorizedDBResources } from '@/d.ts/table';
import type { IPrivilegeDeniedContext, ISqlExecuteResult } from '@/d.ts';
import { EStatus } from '@/d.ts';

export interface IExecuteSQLParams {
  sql: string;
  queryLimit?: number;
  /** 结果集按页取数：每页行数（1–2000） */
  pageSize?: number;
  /** 结果集按页取数：页码（从 1 起） */
  pageIndex?: number;
  showTableColumnInfo?: boolean;
  continueExecutionOnError?: boolean;
  fullLinkTraceEnabled?: boolean;
  tag?: string;
  isExecuteAnyway?: boolean;
  /**
   * 是否拆分执行，传空的话像等于true
   */
  split?: boolean;
  addROWID?: boolean;
}

export interface IExecutePLForMysqlParams extends IExecuteSQLParams {
  wrappedSql?: string;
}

export interface IWorkflowExecuteInfo {
  workflowId: string;
  workflowStatus: string;
  projectName: string;
  execSuccess: boolean;
}

export interface ISQLExecuteTaskSQL {
  sqlTuple: {
    sqlId: string;
    originalSql: string;
    executedSql: string;
  };
  violatedRules: IRule[];
}
export interface ISQLExecuteTask {
  requestId: string;
  sqls: ISQLExecuteTaskSQL[];
  violatedRules: IRule[];
  unauthorizedDBResources: IUnauthorizedDBResources[];
  errorMessage?: string;
  approvalRequired?: boolean;
  workflowInfo?: IWorkflowExecuteInfo;
}

/**
 * 包含拦截信息和执行结果
 */
export interface IExecuteTaskResult {
  hasLintResults?: boolean;
  invalid: boolean;
  executeSuccess: boolean;
  violatedRules: IRule[];
  executeResult: ISqlExecuteResult[];
  lintResultSet?: ISQLLintReuslt[];
  status?: EStatus;
  unauthorizedDBResources?: IUnauthorizedDBResources[];
  unauthorizedSql?: string;
  errorMessage?: string;
  approvalRequired?: boolean;
  workflowInfo?: IWorkflowExecuteInfo;
  privilegeDeniedContext?: IPrivilegeDeniedContext;
}

export function executeSQLPreHandle(
  taskInfo: ISQLExecuteTask,
  params: IExecuteSQLParams | IExecutePLForMysqlParams | string,
  needModal: boolean,
  sessionId: string,
  handleUnauthInModal?: boolean
): {
  data: any;
  lintResultSet: ISQLLintReuslt[];
  pass: boolean;
  status?: EStatus;
} {
  const rootViolatedRules = taskInfo?.violatedRules?.reduce((pre, cur) => {
    if (cur?.violation) {
      return pre.concat({
        sqlTuple: {
          executedSql: cur?.violation?.text,
          offset: cur?.violation?.offset,
          originalSql: cur?.violation?.text
        },
        violatedRules: [cur]
      });
    }
    return pre;
  }, []);
  const unauthorizedDBResources = taskInfo?.unauthorizedDBResources;
  const violatedRules = rootViolatedRules?.concat(taskInfo?.sqls);
  if (unauthorizedDBResources?.length && !handleUnauthInModal) {
    // 无权限库
    return {
      data: {
        invalid: true,
        executeSuccess: false,
        executeResult: [],
        violatedRules: [],
        unauthorizedDBResources,
        unauthorizedSql:
          (params as IExecuteSQLParams)?.sql || (params as string)
      },
      lintResultSet: [],
      pass: false
    };
  }

  const lintResultSet = violatedRules?.reduce((pre, cur) => {
    if (Array.isArray(cur?.violatedRules) && cur?.violatedRules?.length > 0) {
      return pre.concat({
        sql: cur?.sqlTuple?.executedSql,
        violations: cur?.violatedRules?.map((item) => item?.violation)
      });
    } else {
      return pre;
    }
  }, []);
  /**
   * lintResultSet为空数组时，返回的lintStatus默认为submit
   */
  const lintStatus = getLintStatus(lintResultSet);

  if (taskInfo?.workflowInfo) {
    return {
      data: {
        invalid: false,
        executeSuccess: taskInfo.workflowInfo.execSuccess,
        executeResult: [],
        violatedRules: [],
        lintResultSet: [],
        workflowInfo: taskInfo.workflowInfo
      },
      lintResultSet: [],
      pass: false
    };
  }

  if (taskInfo?.errorMessage) {
    return {
      data: {
        invalid: true,
        executeSuccess: false,
        executeResult: [],
        violatedRules: [],
        lintResultSet: [],
        errorMessage: taskInfo.errorMessage
      },
      lintResultSet: [],
      pass: false
    };
  }

  // 没有requestId，即是被拦截了
  if (!taskInfo?.requestId) {
    // 一些场景下不需要弹出SQL确认弹窗
    if (!needModal) {
      return {
        data: {
          hasLintResults: lintResultSet?.length > 0,
          invalid: true,
          executeSuccess: false,
          executeResult: [],
          violatedRules,
          lintResultSet,
          status: lintStatus,
          approvalRequired: taskInfo?.approvalRequired,
          errorMessage: taskInfo?.errorMessage
        },
        status: lintStatus,
        lintResultSet,
        pass: false
      };
    }

    // 当status不为submit时
    if (lintStatus !== EStatus.SUBMIT || unauthorizedDBResources?.length) {
      modal.updateWorkSpaceExecuteSQLModalProps({
        sql:
          (params as IExecutePLForMysqlParams)?.wrappedSql ||
          (params as IExecuteSQLParams)?.sql ||
          (params as string),
        visible: true,
        sessionId,
        lintResultSet,
        unauthorizedDBResources,
        status: unauthorizedDBResources?.length ? EStatus.DISABLED : lintStatus,
        onSave: () => {
          // 关闭SQL确认窗口打开新建数据库变更抽屉
          modal.updateWorkSpaceExecuteSQLModalProps();
          modal.changeCreateAsyncTaskModal(true, {
            sql: (params as IExecuteSQLParams)?.sql || (params as string),
            databaseId:
              sessionManager.sessionMap.get(sessionId).odcDatabase?.id,
            rules: lintResultSet
          });
        },
        // 关闭SQL确认弹窗
        onCancel: () =>
          modal.updateWorkSpaceExecuteSQLModalProps({
            visible: false
          })
      });
    }
  }
  const requestId = taskInfo?.requestId;
  const sqls = taskInfo?.sqls;
  if (!requestId || !sqls?.length) {
    return {
      data: null,
      lintResultSet,
      status: lintStatus,
      pass: false
    };
  }

  return {
    lintResultSet,
    status: lintStatus,
    data: null,
    pass: true
  };
}

function getLintStatus(lintResultSet: ISQLLintReuslt[]) {
  if (Array.isArray(lintResultSet) && lintResultSet?.length) {
    const violations = lintResultSet.reduce((pre, cur) => {
      if (cur?.violations?.length === 0) {
        return pre;
      }
      return pre.concat(...cur?.violations);
    }, []);
    // 含有必须改进， 中断后续操作，禁止执行
    if (violations?.some((violation) => violation?.level === 2)) {
      return EStatus.DISABLED;
      //  全为无需改进，继续原有的后续操作
    } else if (violations?.every((violation) => violation?.level === 0)) {
      return EStatus.SUBMIT;
    } else {
      // 既不含必须改进，又不全是无需改进，需要发起审批
      return EStatus.APPROVAL;
    }
  }
  // 默认返回submit，不中断后续操作
  return EStatus.SUBMIT;
}
