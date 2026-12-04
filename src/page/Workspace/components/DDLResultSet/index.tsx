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

import SubmitConfirm from '@/component/SubmitConfirm';
import Toolbar from '@/component/Toolbar';
import icon, { IConStatus } from '@/component/Toolbar/statefulIcon/index';
import {
  GeneralSQLType,
  ISqlExecuteResultTimer,
  ITable,
  ITableColumn,
  LobExt,
  ResultSetColumn,
  RSModifyDataType,
  TaskType,
  TransState
} from '@/d.ts';
import type { GuideCacheStore } from '@/store/guideCache';
import modal from '@/store/modal';
import type { SettingStore } from '@/store/setting';
import type { SQLStore } from '@/store/sql';
import { ReactComponent as SqlProfile } from '@/svgr/SqlProfile.svg';
import { ReactComponent as SubmitSvg } from '@/svgr/Submit.svg';
import { ReactComponent as TraceSvg } from '@/svgr/Trace.svg';

import { getDataSourceModeConfig } from '@/common/datasource';
import { isDMSWorkbench, openDMSExportFromResultSet } from '@/util/dms/export';
import { uploadTableObject } from '@/common/network/sql';
import {
  downloadDataObject,
  getDataObjectDownloadUrl
} from '@/common/network/table';
import SessionStore from '@/store/sessionManager/session';
import { ReactComponent as MockSvg } from '@/svgr/mock_toolbar.svg';
import { ReactComponent as RollbackSvg } from '@/svgr/Roll-back.svg';
import { getNlsValueKey, isObjectColumn } from '@/util/column';
import { formatMessage } from '@/util/intl';
import { isMongoDBSession } from '@/util/mongodb';
import { generateUniqKey, getBlobValueKey } from '@/util/utils';
import { OBCompare, ODC_TRACE_SUPPORT_VERSION } from '@/util/versionUtils';
import Icon, {
  BarsOutlined,
  CheckOutlined,
  CloseOutlined,
  CloudUploadOutlined,
  CopyOutlined,
  DownOutlined,
  EditOutlined,
  ExportOutlined,
  FilterOutlined,
  MinusOutlined,
  PlusOutlined,
  SyncOutlined,
  UpOutlined
} from '@ant-design/icons';
import type { DataGridRef } from '@oceanbase-odc/ob-react-data-grid';
import {
  defaultOnCopy,
  defaultOnCopyCsv
} from '@oceanbase-odc/ob-react-data-grid';
import type { CalculatedColumn } from '@oceanbase-odc/ob-react-data-grid/lib/types';
import { useControllableValue, useUpdate } from 'ahooks';
import {
  Checkbox,
  Col,
  InputNumber,
  message,
  Popover,
  Row,
  Spin,
  Typography
} from 'antd';
import BigNumber from 'bignumber.js';
import copyToClipboard from 'copy-to-clipboard';
import {
  cloneDeep,
  debounce,
  isNil,
  isNull,
  isString,
  isUndefined
} from 'lodash';
import { inject, observer } from 'mobx-react';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import type { RowType } from '../EditableTable';
import EditableTable from '../EditableTable';
import ColumnModeModal from './ColumnModeModal';
import useColumns, { isNumberType } from './hooks/useColumns';
import useDiscreteCellSelection from './hooks/useDiscreteCellSelection';
import styles from './index.less';
import ResultContext from './ResultContext';
import ResultSetContextMenu from './ResultSetContextMenu';
import StatusBar from './StatusBar';
import {
  copyDiscreteToCsv,
  copyToJSON,
  copyToSQL,
  getColumnNameByColumnKey
} from './util';
import Sync from './Sync';
import {
  BasicInputNumber,
  BasicToolTip,
  SearchInput
} from '@actiontech/dms-kit';

// @ts-ignore
const ToolbarButton = Toolbar.Button;
const ToolbarDivider = Toolbar.Divider;

const { Link } = Typography;
export const DATASET_INDEX_KEY = '_datasetIdx';
/** 工作台结果集「每页行数」产品封顶（S2/S3） */
export const RESULTSET_PAGE_SIZE_MAX = 2000;
const ExpainSvg = icon.EXPAIN;
export enum ColumnOrder {
  ASC = 'ASC',
  DESC = 'DESC',
  NONE = 'NONE'
}
interface IProps {
  sqlStore?: SQLStore;
  settingStore?: SettingStore;
  guideCacheStore?: GuideCacheStore;
  table?: Partial<ITable>;
  session: SessionStore;
  /**
   * 执行语句的ID
   */
  sqlId: string;
  /**
   * 数据是否可以直接编辑，无需前置校验
   */
  isTableData?: boolean;
  isViewData?: boolean;
  isMvViewData?: boolean;
  isShowLimit?: boolean;
  /**
   * 编辑态
   */
  isEditing?: boolean;
  /**
   * 禁止编辑
   */
  disableEdit?: boolean;
  shouldWrapDownload?: boolean;
  showMock?: boolean;
  showExplain?: boolean;
  showTrace?: boolean; // 是否展示trace功能
  showExecutePlan?: boolean;
  showPagination?: boolean;
  allowExport?: boolean; // 是否允许导出
  columns: ResultSetColumn[];
  /**
   * 展示的数据
   */
  rows: any[];
  originSql?: string;
  useUniqueColumnName?: boolean;
  resultHeight: number | string;
  pageKey?: string;
  generalSqlType?: GeneralSQLType;
  timer?: ISqlExecuteResultTimer;
  traceId?: string;
  enableRowId?: boolean;
  autoCommit: boolean;
  withFullLinkTrace?: boolean; // SQL执行结果是否支持Trace功能
  traceEmptyReason?: string; // 若不支持时要展示的Tooltip文本
  withQueryProfile?: boolean; // SQL执行结果是否支持执行剖析
  /**
   * db 查询耗时
   */
  dbTotalDurationMicroseconds?: number;
  /** 当前页码（从 1）；受控 */
  pageIndex?: number;
  /** 当前每页行数（受控，与请求 queryLimit 一致） */
  pageSize?: number;
  /** 是否可能还有下一页 */
  hasNext?: boolean;
  /** 是否支持按窗口翻页；默认 true */
  pageable?: boolean;
  /** 翻页 / 改每页行数请求中 */
  pageLoading?: boolean;
  onRefresh?: (limit: number) => void;
  /** 翻到指定页（pageIndex 从 1）；成功后由父组件整页替换 rows */
  onPageChange?: (pageIndex: number, pageSize: number) => void | Promise<void>;
  /** 确认每页行数后重置到第 1 页 */
  onPageSizeChange?: (pageSize: number) => void | Promise<void>;
  onSubmitRows?: (
    newRows,
    limit: number,
    autoCommit: boolean,
    columnList?: Partial<ITableColumn>[]
  ) => void;
  onExport?: (limit: number) => void;
  onShowExecuteDetail?: () => void;
  onShowTrace?: () => void;
  onUpdateEditing?: (editing: boolean) => void;
  onOpenExecutingDetailModal?: (
    traceId: string,
    sql?: string,
    sessionId?: string,
    traceEmptyReason?: string
  ) => void;
  isExternalTable?: boolean; // 是否为外表
}
const DDLResultSet: React.FC<IProps> = function (props) {
  const {
    isTableData,
    isViewData,
    isMvViewData,
    isShowLimit,
    session,
    rows: originRows,
    columns,
    showPagination,
    sqlStore,
    guideCacheStore,
    timer,
    settingStore,
    showExplain,
    showTrace = false,
    showExecutePlan = false,
    showMock,
    allowExport = true,
    table,
    resultHeight,
    useUniqueColumnName,
    disableEdit,
    sqlId,
    autoCommit,
    dbTotalDurationMicroseconds,
    withFullLinkTrace = false,
    withQueryProfile = false,
    traceEmptyReason = '',
    onUpdateEditing,
    onRefresh,
    onPageChange,
    onPageSizeChange,
    onShowExecuteDetail,
    onShowTrace,
    onExport,
    onSubmitRows,
    enableRowId,
    traceId,
    onOpenExecutingDetailModal,
    originSql,
    isExternalTable,
    pageIndex: controlledPageIndex,
    pageSize: controlledPageSize,
    hasNext: controlledHasNext,
    pageable: controlledPageable = true,
    pageLoading = false
  } = props;
  const sessionId = session?.sessionId;
  const obVersion = session?.params?.obVersion;
  const isMongo = isMongoDBSession(session);
  const update = useUpdate();
  const defaultPageSize = session?.params?.queryLimit || 1000;
  const maxPageSize = Math.min(
    RESULTSET_PAGE_SIZE_MAX,
    session?.params?.maxQueryLimit || RESULTSET_PAGE_SIZE_MAX
  );

  /**
   * 编辑中的rows
   */
  const [editRows, setEditRows] = useState(null);
  /**
   * 每页行数（即请求 queryLimit）
   */
  const [limit, setLimit] = useState(defaultPageSize);
  const confirmedLimitRef = useRef(defaultPageSize);
  const [localPageFetching, setLocalPageFetching] = useState(false);
  const isPageBusy = pageLoading || localPageFetching;
  /**
   * 表数据搜索
   */
  const [searchKey, setSearchKey] = useState('');
  /**
   * 列模式展示隐藏
   */
  const [showColumnMode, setShowColumnMode] = useState(false);
  /**
   * 展示的列
   */
  const [columnsToDisplay, _setColumnsToDisplay] = useState([]);
  /**
   * 选中的rows
   */
  const [selectedCellRowsKey, setSelectedCellRowsKey] = useState<React.Key[]>(
    []
  );
  /**
   * 选中的cell column
   */
  const [selectedCellColumnsKey, setSelectedCellColumnsKey] = useState<
    React.Key[]
  >([]);
  /**
   * 是否处于编辑态
   */
  const [isEditing, setIsEditing] = useControllableValue(props, {
    defaultValue: false,
    valuePropName: 'isEditing',
    trigger: 'onUpdateEditing'
  });

  /**
   * 是否正在提交中
   */
  const [isSubmitting, setIsSubmitting] = useState(false);

  /**
   * 设置显示的columns，需要重新触发布局
   */
  const setColumnsToDisplay = useCallback(
    (v) => {
      _setColumnsToDisplay(v);
      setTimeout(() => {
        window.dispatchEvent(new Event('resize'));
      });
    },
    [_setColumnsToDisplay]
  );
  /**
   * 设置编辑态
   */
  useEffect(() => {
    if (isEditing) {
      setEditRows(originRows);
    } else {
      setEditRows(null);
    }
  }, [isEditing]);

  /**
   * Mongo 确认修改本地校验失败：退出编辑态并恢复行数据。
   * 探针可再次「开启编辑」，避免脏单元格卡住后续编辑器。
   */
  useEffect(() => {
    if (!isMongo) {
      return undefined;
    }
    const onValidateFailed = () => {
      const resetRows = cloneDeep(originRows);
      gridRef.current?.setRows?.(resetRows);
      setEditRows(null);
      setIsEditing(false);
    };
    window.addEventListener(
      'odc-mongo-resultset-validation-failed',
      onValidateFailed
    );
    return () => {
      window.removeEventListener(
        'odc-mongo-resultset-validation-failed',
        onValidateFailed
      );
    };
  }, [isMongo, originRows, setIsEditing]);
  /**
   * react-grid
   */
  const gridRef = useRef<DataGridRef>(null);
  const datagridContainerRef = useRef<HTMLDivElement>(null);
  /**
   * 当外部 rows 数据发生变化时（例如加载原文数据后），同步更新 DataGrid 内部的行状态。
   * DataGrid 以 initialRows 作为初始态，不会自动响应 prop 变化，需要手动调用 setRows。
   */
  const isFirstRowsRender = useRef(true);
  useEffect(() => {
    if (isFirstRowsRender.current) {
      isFirstRowsRender.current = false;
      return;
    }
    if (!isEditing) {
      gridRef.current?.setRows(originRows);
    }
  }, [originRows]);
  /**
   * Editabletable
   */
  const _editableRef = useRef<{
    selectedRows: Set<React.Key>;
  }>(null);

  /**
   * 移动光标到指定行
   */
  const setSelectedRowIndex = useCallback((rowIdx: number) => {
    gridRef.current?.selectCell?.({
      rowIdx,
      columnIdx: 1
    });
    setTimeout(() => {
      /**
       * grid 触发onchange的时候，自身的selectRange还没更新，所以需要过一下更新
       */
      update();
    });
  }, []);
  const rowsRef = useRef<any[]>();

  /**
   * 切换编辑态和原始数据的rows
   */
  const rows: any[] = useMemo(() => {
    return editRows || originRows;
  }, [originRows, editRows]);
  rowsRef.current = rows;
  /**
   * 表格实际展示的rows，比如过滤后的rows。
   */
  const filterRows = gridRef.current?.rows;
  /**
   * 外部columns更新，自身的columns需要更新。
   */
  useEffect(() => {
    if (columns) {
      if (enableRowId) {
        setColumnsToDisplay(
          cloneDeep(columns.filter((column) => !column.internal))
        );
      } else {
        setColumnsToDisplay(
          cloneDeep(
            columns.filter(
              (column) =>
                column.name.toUpperCase() !== 'ROWID' && !column.internal
            )
          )
        );
      }
    }
  }, [columns, enableRowId]);

  /**
   * 选中的cell发生变化
   */
  const onSelectedChange = useCallback((keys, columnKeys) => {
    setSelectedCellColumnsKey(columnKeys);
    setSelectedCellRowsKey(keys);
  }, []);
  const handleCancel = () => {
    setIsEditing(false);
    gridRef.current?.setRows(originRows);
  };
  /**
   * 添加一行
   */
  const handleAddRow = useCallback(() => {
    const row = {
      _rowIndex: generateUniqKey()
    };
    gridRef.current?.addRows([row]);
  }, [columns, rows]);
  /**
   * 删除一行
   */
  const handleDeleteRows = useCallback(() => {
    gridRef.current?.deleteRows();
  }, [_editableRef, editRows]);
  /**
   * 复制一行
   */
  const handleCopyRow = useCallback(() => {
    const rowKey = selectedCellRowsKey[0];
    if (isNil(rowKey)) {
      return;
    }
    const rowIdx = rows?.findIndex((row) => {
      return row._rowIndex === rowKey;
    });
    const selectedRow = rows[rowIdx];
    if (selectedRow) {
      const clonedRow = cloneDeep(selectedRow); // 需要将大对象类型列置空

      columns.forEach((c) => {
        if (isObjectColumn(c.columnType)) {
          clonedRow[c.key] = clonedRow[c.key] ? '' : null;
        }
      });
      const row = {
        ...clonedRow,
        _deleted: false,
        modified: false,
        _originRow: null,
        _rowIndex: generateUniqKey()
      };
      gridRef.current?.addRows([row]);
    }
  }, [columns, rows, selectedCellRowsKey, gridRef]);
  useEffect(() => {
    if (controlledPageSize && controlledPageSize > 0) {
      setLimit(controlledPageSize);
      confirmedLimitRef.current = controlledPageSize;
      return;
    }
    if (session?.params?.queryLimit) {
      setLimit((prev) =>
        prev === 1000 || !prev ? session.params.queryLimit : prev
      );
    }
  }, [controlledPageSize, session?.params?.queryLimit]);

  const pageIndex = controlledPageIndex ?? 1;
  const effectivePageSize = limit || controlledPageSize || defaultPageSize;
  const queryOffset = Math.max(0, (pageIndex - 1) * effectivePageSize);
  const hasNext =
    typeof controlledHasNext === 'boolean'
      ? controlledHasNext
      : rows.length >= effectivePageSize;
  const pageable = controlledPageable !== false;
  const rowRangeText =
    rows.length > 0 ? `${queryOffset + 1}-${queryOffset + rows.length}` : '';

  const editGuardTip = formatMessage({
    id: 'odc.components.DDLResultSet.EditGuardPaginationTip',
    defaultMessage: '请先确认修改或取消后再翻页或修改每页行数'
  });

  const confirmPageSize = useCallback(async () => {
    // S4 §10.2：编辑态禁止改每页行数（含回车/失焦），禁止静默丢编辑
    if (isEditing) {
      return;
    }
    const nextSize = Number(limit) || 0;
    if (nextSize < 1 || nextSize > maxPageSize) {
      message.warning(
        formatMessage(
          {
            id: 'odc.components.DDLResultSet.PageSizeOutOfRange',
            defaultMessage: '每页行数须在 1–{max} 之间'
          },
          { max: maxPageSize }
        )
      );
      setLimit(confirmedLimitRef.current);
      return;
    }
    if (isPageBusy) {
      return;
    }
    if (
      nextSize === confirmedLimitRef.current &&
      (controlledPageIndex ?? 1) === 1
    ) {
      return;
    }
    setLocalPageFetching(true);
    try {
      if (onPageSizeChange) {
        await onPageSizeChange(nextSize);
      } else if (onRefresh) {
        await onRefresh(nextSize);
      }
      confirmedLimitRef.current = nextSize;
    } finally {
      setLocalPageFetching(false);
    }
  }, [
    isEditing,
    limit,
    maxPageSize,
    isPageBusy,
    onPageSizeChange,
    onRefresh,
    controlledPageIndex
  ]);

  const goToPage = useCallback(
    async (nextPageIndex: number) => {
      // S4 §10.2：编辑态禁止翻页请求
      if (!onPageChange || isPageBusy || isEditing) {
        return;
      }
      const pageSize = limit || defaultPageSize;
      setLocalPageFetching(true);
      try {
        await onPageChange(nextPageIndex, pageSize);
      } finally {
        setLocalPageFetching(false);
      }
    },
    [onPageChange, isPageBusy, isEditing, limit, defaultPageSize]
  );

  const handleExport = useCallback(() => {
    if (isDMSWorkbench()) {
      openDMSExportFromResultSet({
        dataSourceName: session.odcDatabase?.dataSource?.name,
        schemaName: session.database?.dbName,
        originSql,
        connectionType: session.connection?.type,
        tableName: table?.tableName
      });
      return;
    }
    onExport?.(limit || 1000);
  }, [onExport, limit, session, originSql, table?.tableName]);
  const handleEditPropertyInCell = useCallback(
    (newRows) => {
      setEditRows(newRows);
    },
    [rows]
  );
  const handleToggleEditable = useCallback(async () => {
    setIsEditing(true);
  }, [setIsEditing]);
  const downloadObjectData = (columnKey, row) => {
    const columnIndex = columns.findIndex((column) => {
      return column.key === columnKey;
    });
    const rowIndex = row._rowIndex;
    downloadDataObject(
      sqlId,
      columnIndex,
      rowIndex,
      sessionId,
      session?.database?.dbName
    );
  };
  const getDonwloadUrl = async (columnKey, row) => {
    const columnIndex = columns.findIndex((column) => {
      return column.key === columnKey;
    });
    const rowIndex = row._rowIndex;
    return await getDataObjectDownloadUrl(
      sqlId,
      columnIndex,
      rowIndex,
      sessionId,
      session?.database?.dbName
    );
  };
  const handleForbidCopy = useCallback(() => {
    message.warning(
      formatMessage({
        id: 'odc.components.DDLResultSet.CopyForbidden',
        defaultMessage:
          '根据数据安全策略，已禁止从结果集直接复制数据。如需获取数据，请通过「导出」创建数据导出工单。'
      })
    );
  }, []);

  /** FE-S2-02/03：离散拼接与开关门禁；hook 定义在后，经 ref 供菜单/快捷键共用 */
  const getDiscreteCopyTextRef = useRef<() => string | null>(() => null);
  /** FE-S2-04/05：非连续判定与离散 keys，供「输出到剪切板」子项矩阵 */
  const hasDiscreteMultiRef = useRef<() => boolean>(() => false);
  const getDiscreteKeysRef = useRef<() => Set<string>>(() => new Set());

  const handleResultSetCopy = useCallback(
    (grid?: DataGridRef | null) => {
      if (!settingStore.enableResultSetCopy) {
        handleForbidCopy();
        return;
      }
      const discreteText = getDiscreteCopyTextRef.current();
      if (discreteText != null) {
        copyToClipboard(discreteText);
        return;
      }
      if (grid) {
        defaultOnCopy(grid);
      }
    },
    [handleForbidCopy, settingStore]
  );

  const getMenus = useCallback(
    (row: any, rowColumn: CalculatedColumn<any, any>) => {
      if (!row) {
        return [];
      }
      const { key: columnKey } = rowColumn;
      const selectedRange = gridRef.current?.selectedRange;
      const isSingleSelected =
        selectedRange?.columnIdx === selectedRange?.endColumnIdx &&
        selectedRange?.rowIdx === selectedRange?.endRowIdx;
      const tableColumns: Partial<ITableColumn>[] = table?.columns;
      const columnName = getColumnNameByColumnKey(columnKey, columns);
      const column: Partial<ResultSetColumn> = columns?.find((column) => {
        return column?.key === columnKey;
      });
      const isMasked = column?.masked;
      const isSelectedRow = !!gridRef.current?.selectedRows?.size;
      const enableCopy = settingStore.enableResultSetCopy;
      const isNoncontiguousMulti = hasDiscreteMultiRef.current();
      const clipChildren = isMongo
        ? [
            {
              key: 'clip-csv',
              text: 'CSV',
              onClick: clipCsv
            },
            {
              key: 'clip-json',
              text: 'JSON',
              onClick: clipJson
            }
          ]
        : [
            {
              key: 'clip-sql',
              text: 'SQL',
              disabled: isNoncontiguousMulti,
              onClick: clipSQL
            },
            {
              key: 'clip-csv',
              text: 'CSV',
              onClick: clipCsv
            }
          ];
      const clipMenu = enableCopy
        ? {
            key: 'clip',
            text: formatMessage({
              id: 'odc.components.DDLResultSet.OutputToShearPlate',
              defaultMessage: '输出到剪切板'
            }),
            isShowRowSelected: true,
            // 输出到剪切板
            children: clipChildren
          }
        : null;
      function copy() {
        handleResultSetCopy(gridRef.current);
      }
      function clipSQL() {
        if (hasDiscreteMultiRef.current()) {
          return;
        }
        if (!tableColumns || (!columnName && !isSelectedRow)) {
          copyToSQL(
            gridRef.current,
            columns,
            undefined,
            session?.connection?.dialectType,
            rows
          );
        } else {
          copyToSQL(
            gridRef.current,
            columns,
            table?.tableName,
            session?.connection?.dialectType,
            rows
          );
        }
      }
      function clipCsv() {
        const discreteKeys = getDiscreteKeysRef.current();
        if (
          discreteKeys.size > 0 &&
          copyDiscreteToCsv(gridRef.current, '_rowIndex', discreteKeys, columns)
        ) {
          return;
        }
        defaultOnCopyCsv(gridRef.current);
      }
      function clipJson() {
        copyToJSON(gridRef.current, columns, {
          rowKeyName: '_rowIndex',
          discreteKeys: getDiscreteKeysRef.current(),
          allRows: rows
        });
      }
      if (isSelectedRow) {
        return [clipMenu].filter(Boolean);
      }
      if (!tableColumns) {
        return enableCopy
          ? [
              {
                key: 'copy',
                text: formatMessage({
                  id: 'odc.components.ConnectionCardList.Copy',
                  defaultMessage: '复制'
                }),
                onClick: copy
              },
              clipMenu
            ].filter(Boolean)
          : [];
      }
      if (!column) {
        return [];
      }
      const showUpload =
        isObjectColumn(column.columnType) && isEditing && !column.readonly;
      const showDownload =
        isObjectColumn(column.columnType) &&
        isSingleSelected &&
        settingStore.enableDataExport &&
        !isMasked;
      return [
        enableCopy && {
          key: 'copy',
          text: formatMessage({
            id: 'odc.components.ConnectionCardList.Copy',
            defaultMessage: '复制'
          }),
          onClick: copy
        },
        clipMenu,
        // 仅业务列可「设置为 Null」；`_id`/`_raw_json` 等 readonly 列不展示
        isEditing &&
          isSingleSelected &&
          !column.readonly && {
            key: 'setnull',
            text: formatMessage({
              id: 'odc.components.DDLResultSet.SetToNull',
              defaultMessage: '设置为 Null'
            }),
            // 设置为 Null
            disabled: isNull(row[columnKey]),
            onClick: () => {
              const targetRowIndex = rows.findIndex(
                (newRow) => newRow._rowIndex === row._rowIndex
              );
              gridRef?.current?.setCellsByRowIndex(targetRowIndex, {
                [columnKey]: null,
                [getBlobValueKey(columnKey)]: null,
                [getNlsValueKey(columnKey)]: null
              });
            }
          },
        // Mongo 无「设置为默认值」语义
        isEditing &&
          isSingleSelected &&
          !isMongo && {
            key: 'setDefault',
            text: formatMessage({
              id: 'odc.components.DDLResultSet.DefaultValue',
              defaultMessage: '设置为默认值'
            }),
            // 设置为默认值
            disabled: isUndefined(row[columnKey]) || column.readonly,
            onClick: () => {
              const targetRowIndex = rows.findIndex(
                (newRow) => newRow._rowIndex === row._rowIndex
              );
              gridRef?.current?.setCellsByRowIndex(targetRowIndex, {
                [columnKey]: undefined,
                [getBlobValueKey(columnKey)]: null
              });
            }
          },
        showDownload && {
          key: 'download',
          text: formatMessage({
            id: 'odc.components.DDLResultSet.DownloadAndView',
            defaultMessage: '下载查看'
          }),
          // 下载查看
          disabled:
            isNil(row[columnKey]) ||
            (row._originRow && isNil(row._originRow[columnKey])) ||
            row._created,
          onClick: () => {
            downloadObjectData(columnKey, row);
          }
        },
        showUpload && {
          key: 'upload',
          text: formatMessage({
            id: 'odc.components.DDLResultSet.UploadAndModify',
            defaultMessage: '上传修改'
          }),
          onClick: () => {
            const upload = document.createElement('input');
            upload.setAttribute('type', 'file');
            upload.setAttribute('id', '_resultUpload');
            document.body.appendChild(upload);
            upload.addEventListener('change', async (e: Event) => {
              const file = upload.files?.[0];
              if (file) {
                const serverFileName = await uploadTableObject(file, sessionId);
                if (serverFileName) {
                  const targetRowIndex = rowsRef.current?.findIndex(
                    (newRow) => newRow._rowIndex === row._rowIndex
                  );
                  gridRef?.current?.setCellsByRowIndex(targetRowIndex, {
                    [columnKey]: serverFileName,
                    [getBlobValueKey(columnKey)]: new LobExt(
                      serverFileName,
                      RSModifyDataType.FILE
                    )
                  });
                  message.success(
                    `${file.name} ` +
                      formatMessage({
                        id: 'workspace.window.table.object.upload.success',
                        defaultMessage: '上传成功'
                      })
                  );
                } else {
                  message.error(
                    `${file.name} ` +
                      formatMessage({
                        id: 'workspace.window.table.object.upload.failure',
                        defaultMessage: '上传失败'
                      })
                  );
                }
              }
            });
            upload.addEventListener('onblur', () => {
              document.body.removeChild(upload);
            });
            upload.click();
          }

          // 上传修改
        }
      ].filter(Boolean);
    },
    [
      table,
      columns,
      isEditing,
      gridRef,
      downloadObjectData,
      rows,
      sessionId,
      session,
      settingStore,
      isMongo,
      handleResultSetCopy
    ]
  );
  const getContextMenuConfig = useCallback(
    function (row: any, column: CalculatedColumn<any, any>) {
      return getMenus(row, column);
    },
    [getMenus]
  );
  const handleChangeSearchKey = useCallback(
    debounce(
      (v) => {
        setSearchKey(v);
      },
      500,
      {
        leading: false,
        trailing: true
      }
    ),
    []
  );

  /**
   * 选中并且为单行的时候才会存在，用来标识当前单选情况下的行
   */
  let selectedRowIdx;
  let filterRowIdx;
  if (selectedCellRowsKey.length === 1) {
    selectedRowIdx = rows.findIndex(
      (row) => row._rowIndex == selectedCellRowsKey[0]
    );
    filterRowIdx = filterRows.findIndex(
      (row) => row._rowIndex == selectedCellRowsKey[0]
    );
  }
  const rgdColumns = useColumns(
    columnsToDisplay,
    isEditing,
    !!sqlId,
    originRows,
    session?.connection?.dialectType,
    isMongo
  );

  /** FE-S2-01：Ctrl/Cmd 非连续点选 / 取消 / 高亮；单击与拖拽恢复连续选区 */
  const { columnsWithDiscrete, getDiscreteCopyText, discreteKeys } =
    useDiscreteCellSelection({
      gridRef,
      containerRef: datagridContainerRef,
      rowKeyName: '_rowIndex',
      columns: rgdColumns
    });
  getDiscreteCopyTextRef.current = getDiscreteCopyText;
  hasDiscreteMultiRef.current = () => discreteKeys.size >= 2;
  getDiscreteKeysRef.current = () => discreteKeys;

  useEffect(() => {
    gridRef.current?.setColumns?.(columnsWithDiscrete ?? []);
  }, [columnsWithDiscrete]);

  const pasteFormatter = useCallback(
    function pasteFormatter(
      row: RowType<any>,
      column: CalculatedColumn<RowType<any>, any>,
      value: any
    ) {
      const nativeColumn = columnsToDisplay.find(
        (item) => item.key === column.key
      );
      const originValue = row[column.key];
      if (!nativeColumn) return originValue;
      if (isObjectColumn(nativeColumn.columnType)) return originValue;
      if (isNumberType(nativeColumn.columnType)) {
        if (!value) {
          return null;
        } else {
          value = new BigNumber(value);
          return value.isNaN() ? originValue : value.toString();
        }
      }
      return value;
    },
    [columnsToDisplay]
  );
  const isInTransaction = session?.transState?.transState === TransState.IDLE;

  const updateExecutePlanGuideCache = () => {
    guideCacheStore.setDataByKey(guideCacheStore.cacheEnum.executePlan);
  };
  const executeGuideTipContent = () => {
    if (guideCacheStore?.[guideCacheStore.cacheEnum.executePlan]) return null;
    return (
      <div style={{ color: 'var(--text-color-secondary)' }}>
        <div
          style={{
            fontSize: 14,
            color: 'var(--text-color-primary)',
            fontWeight: 500
          }}
        >
          {formatMessage({
            id: 'src.page.Workspace.components.DDLResultSet.E32AB474',
            defaultMessage: 'SQL 执行画像'
          })}
        </div>
        <div>
          {formatMessage({
            id: 'src.page.Workspace.components.DDLResultSet.6477DD60',
            defaultMessage:
              '集合 SQL 的执行详情、物理执行计划、全链路诊断的多维度视图，帮助快速定位执行慢查询的根因'
          })}
        </div>
        <img
          style={{ width: 280, display: 'block', paddingBottom: 8 }}
          src={window.publicPath + `img/profile.jpeg`}
        />

        <Link onClick={updateExecutePlanGuideCache}>
          {formatMessage({
            id: 'src.page.Workspace.components.DDLResultSet.90E40FCF',
            defaultMessage: '我知道了'
          })}
        </Link>
      </div>
    );
  };

  // 分析按钮组（执行计划、Trace等）
  const getAnalysisButtons = () => {
    const buttons = [];

    // 执行画像按钮
    if (showExecutePlan && withQueryProfile) {
      buttons.push(
        <ToolbarButton
          key="execute-profile"
          text={formatMessage({
            id: 'src.page.Workspace.components.DDLResultSet.22F863D6',
            defaultMessage: '执行画像'
          })}
          icon={<Icon component={SqlProfile} />}
          onClick={() => {
            onOpenExecutingDetailModal?.(
              traceId,
              originSql,
              null,
              traceEmptyReason
            );
            setTimeout(() => {
              updateExecutePlanGuideCache();
            }, 1000);
          }}
          tip={executeGuideTipContent()}
          overlayInnerStyle={{ width: 300 }}
        />
      );
    } else {
      // 执行计划按钮
      if (showExplain) {
        if (
          [GeneralSQLType.DML, GeneralSQLType.DQL].includes(
            props?.generalSqlType
          ) &&
          props?.traceId
        ) {
          buttons.push(
            <ToolbarButton
              key="execute-plan"
              text={formatMessage({
                id: 'odc.components.DDLResultSet.Plan',
                defaultMessage: '计划'
              })}
              icon={<ExpainSvg status={IConStatus.INIT} />}
              onClick={() => {
                onShowExecuteDetail?.();
              }}
            />
          );
        } else {
          buttons.push(
            <BasicToolTip
              key="execute-plan-disabled"
              title={
                [GeneralSQLType.DDL, GeneralSQLType.OTHER].includes(
                  props?.generalSqlType
                )
                  ? formatMessage({
                      id: 'odc.components.DDLResultSet.TheCurrentStatementTypeDoes',
                      defaultMessage: '当前语句类型不支持查看执行详情'
                    })
                  : formatMessage({
                      id: 'odc.components.DDLResultSet.TheTraceIdIsEmpty',
                      defaultMessage:
                        'TRACE ID 为空，请确保该语句运行时 enable_sql_audit 系统参数及 ob_enable_trace_log 变量值均为 ON'
                    })
              }
            >
              <ToolbarButton
                icon={<ExpainSvg status={IConStatus.INIT} />}
                onClick={() => {
                  onShowExecuteDetail?.();
                }}
                disabled
              />
            </BasicToolTip>
          );
        }
      }

      // Trace按钮
      if (showTrace) {
        if (
          isString(obVersion) &&
          OBCompare(obVersion, ODC_TRACE_SUPPORT_VERSION, '>=')
        ) {
          buttons.push(
            <ToolbarButton
              key="trace"
              text={
                withFullLinkTrace
                  ? formatMessage({
                      id: 'odc.src.page.Workspace.components.DDLResultSet.FullLinkTrace',
                      defaultMessage: '全链路 Trace'
                    })
                  : traceEmptyReason
              }
              disabled={!withFullLinkTrace}
              icon={<TraceSvg />}
              onClick={() => {
                onShowTrace?.();
              }}
            />
          );
        } else {
          buttons.push(
            <ToolbarButton
              key="trace-disabled"
              text={traceEmptyReason}
              disabled={true}
              icon={<TraceSvg />}
              onClick={() => {
                onShowTrace?.();
              }}
            />
          );
        }
      }
    }

    return buttons;
  };

  // 编辑状态按钮组
  const getEditingButtons = () => {
    if (!isEditing) return [];

    const buttons = [];

    // 提交相关按钮（Mongo 无事务提交语境，隐藏「修改并提交」）
    if (!autoCommit && !isMongo) {
      buttons.push(
        <SubmitConfirm
          key="modify-submit"
          onConfirm={() => {
            onSubmitRows?.(editRows, limit || 1000, true, table.columns);
          }}
        >
          <ToolbarButton
            text={formatMessage({
              id: 'odc.components.DDLResultSet.ModifyAndSubmit',
              defaultMessage: '修改并提交'
            })}
            icon={<CloudUploadOutlined />}
            status={isSubmitting ? IConStatus.RUNNING : IConStatus.INIT}
            isShowText
          />
        </SubmitConfirm>
      );
    }

    buttons.push(
      <ToolbarButton
        key="confirm-modify"
        text={formatMessage({
          id: 'odc.components.DDLResultSet.ConfirmModification',
          defaultMessage: '确认修改'
        })}
        icon={<CheckOutlined />}
        isShowText
        status={isSubmitting ? IConStatus.RUNNING : IConStatus.INIT}
        onClick={async () => {
          setIsSubmitting(true);
          try {
            // 优先用 grid 当前行（含未关编辑器时已写入的单元格值）
            const latestRows = gridRef.current?.rows || editRows;
            await onSubmitRows?.(
              latestRows,
              limit || 1000,
              false,
              table.columns
            );
          } finally {
            setIsSubmitting(false);
          }
        }}
      />
    );

    buttons.push(
      <ToolbarButton
        key="cancel"
        text={formatMessage({
          id: 'odc.components.DDLResultSet.Cancel',
          defaultMessage: '取消'
        })}
        icon={<CloseOutlined />}
        isShowText
        onClick={handleCancel}
      />
    );

    return buttons;
  };

  const enableEditLabel = formatMessage({
    id: 'workspace.window.sql.button.edit.enable',
    defaultMessage: '开启编辑'
  });
  // tip 需同时含「开启编辑」与「无主键不可编辑」，供工具栏 tip 探测与禁编原因断言
  const notEditableTip = formatMessage({
    id: 'odc.components.DDLResultSet.EnableEditDisabledNoPrimaryKey',
    defaultMessage: '开启编辑：无主键不可编辑'
  });

  const renderEnableEditButton = (key: string, onClick: () => void) => (
    <ToolbarButton
      key={key}
      text={enableEditLabel}
      icon={<EditOutlined />}
      disabled={!!disableEdit}
      tip={disableEdit ? notEditableTip : null}
      onClick={onClick}
    />
  );

  // 表格数据编辑按钮组
  const getTableDataEditButtons = () => {
    if (!isTableData) return [];

    if (isEditing) {
      if (disableEdit) {
        return [];
      }
      // Mongo：禁止增删行 / 复制当前行
      if (isMongo) {
        return [];
      }
      return [
        <ToolbarButton
          key="add-row"
          text={formatMessage({
            id: 'workspace.window.sql.button.add',
            defaultMessage: '添加行'
          })}
          icon={<PlusOutlined />}
          onClick={handleAddRow}
        />,
        <ToolbarButton
          key="delete-row"
          text={formatMessage({
            id: 'workspace.window.sql.button.delete',
            defaultMessage: '删除行'
          })}
          icon={<MinusOutlined />}
          onClick={handleDeleteRows}
        />,
        <ToolbarButton
          key="copy-row"
          disabled={!rows[selectedRowIdx]}
          text={formatMessage({
            id: 'workspace.window.sql.button.copy',
            defaultMessage: '复制当前行'
          })}
          icon={<CopyOutlined />}
          onClick={handleCopyRow}
        />
      ];
    } else {
      const buttons = [
        renderEnableEditButton('enable-edit', () => {
          if (disableEdit) {
            return;
          }
          setIsEditing(true);
        })
      ];

      // Mongo：无事务「提交 / 回滚」；不可编结果集亦不展示事务按钮
      if (!autoCommit && !isMongo && !disableEdit) {
        buttons.push(
          <SubmitConfirm
            key="commit"
            onConfirm={async () => {
              await sqlStore.commit(
                props.pageKey,
                sessionId,
                session?.database?.dbName
              );
              onRefresh(limit || 1000);
            }}
            disabled={isInTransaction}
          >
            <ToolbarButton
              text={formatMessage({
                id: 'odc.components.DDLResultSet.Submitted',
                defaultMessage: '提交'
              })}
              icon={<Icon component={SubmitSvg} />}
            />
          </SubmitConfirm>,
          <SubmitConfirm
            key="rollback"
            onConfirm={async () => {
              await sqlStore.rollback(
                props.pageKey,
                sessionId,
                session?.database?.dbName
              );
              onRefresh(limit || 1000);
            }}
            isRollback
            disabled={isInTransaction}
          >
            <ToolbarButton
              text={formatMessage({
                id: 'odc.components.DDLResultSet.Rollback',
                defaultMessage: '回滚'
              })}
              icon={<Icon component={RollbackSvg} />}
            />
          </SubmitConfirm>
        );
      }

      return buttons;
    }
  };

  // 非表格数据编辑按钮组
  const getNonTableDataEditButtons = () => {
    if (isTableData) return [];

    if (isEditing) {
      if (disableEdit) {
        return [];
      }
      // Mongo：禁止增删行 / 复制当前行
      if (isMongo) {
        return [];
      }
      return [
        <ToolbarButton
          key="add-row-non-table"
          disabled={!isEditing}
          text={formatMessage({
            id: 'workspace.window.sql.button.edit.add',
            defaultMessage: '添加一行'
          })}
          icon={<PlusOutlined />}
          onClick={handleAddRow}
        />,
        <ToolbarButton
          key="delete-non-table"
          disabled={!isEditing}
          text={formatMessage({
            id: 'workspace.window.sql.button.edit.delete',
            defaultMessage: '删除'
          })}
          icon={<MinusOutlined />}
          onClick={handleDeleteRows}
        />,
        <ToolbarButton
          key="copy-non-table"
          disabled={!isEditing || !rows[selectedRowIdx]}
          text={formatMessage({
            id: 'workspace.window.sql.button.copy',
            defaultMessage: '复制当前行'
          })}
          icon={<CopyOutlined />}
          onClick={handleCopyRow}
        />
      ];
    } else {
      return [
        renderEnableEditButton('enable-edit-non-table', () => {
          if (disableEdit) {
            return;
          }
          handleToggleEditable();
        })
      ];
    }
  };

  // 操作按钮组（导出、模拟数据等）
  const getActionButtons = () => {
    const buttons = [];

    // 导出按钮
    if (
      !isEditing &&
      allowExport &&
      onExport &&
      settingStore.enableDBExport &&
      getDataSourceModeConfig(
        session?.connection?.type
      )?.features?.task?.includes(TaskType.EXPORT_RESULT_SET)
    ) {
      buttons.push(
        <ToolbarButton
          key="export"
          text={formatMessage({
            id: 'odc.components.DDLResultSet.DownloadData',
            defaultMessage: '下载数据'
          })}
          icon={<ExportOutlined />}
          onClick={handleExport}
        />
      );
    }

    // 模拟数据按钮
    // if (
    //   !isEditing &&
    //   !isExternalTable &&
    //   showMock &&
    //   getDataSourceModeConfig(
    //     session?.connection?.type
    //   )?.features?.task?.includes(TaskType.DATAMOCK)
    // ) {
    //   buttons.push(
    //     <ToolbarButton
    //       key="mock"
    //       text={formatMessage({
    //         id: 'odc.components.DDLResultSet.AnalogData',
    //         defaultMessage: '模拟数据'
    //       })}
    //       icon={<Icon component={MockSvg} />}
    //       onClick={() => {
    //         modal.changeDataMockerModal(true, {
    //           tableName: table?.tableName,
    //           databaseId: session?.database?.databaseId
    //         });
    //       }}
    //     />
    //   );
    // }

    return buttons;
  };

  // 分页按钮组：按页取数（上一页 / 页码区间 / 下一页）；无 onPageChange 时不展示（避免残留滚动语义）
  // S4 §10.2：isEditing 时禁用翻页并提示，禁止「丢弃并翻页」
  const getPaginationButtons = () => {
    if (!showPagination || !rows.length || !onPageChange) return [];

    const prevDisabled = pageIndex <= 1 || isPageBusy || isEditing;
    const nextDisabled =
      isEditing ||
      !hasNext ||
      !pageable ||
      isPageBusy ||
      rows.length < effectivePageSize;

    // 分页导航不用 ToolbarButton（其 BasicToolTip 会包 ant-space，
    // PW 工具 xpath 命中 ant-space-item 后 isDisabled() 误判为可用）。
    // 使用可被 aria-disabled / ant-btn-disabled 直接识别的包装节点。
    const pageNavButton = (
      key: string,
      disabled: boolean,
      label: string,
      icon: React.ReactNode,
      onClick: () => void
    ) => (
      <div
        key={key}
        className={`basic-tooltips-wrapper css-odc-page-nav${
          disabled ? ' ant-btn-disabled' : ''
        }`}
        role="button"
        {...(disabled
          ? { 'aria-disabled': 'true', disabled: true }
          : { 'aria-disabled': 'false' })}
        title={isEditing ? editGuardTip : label}
        onClick={() => {
          if (!disabled) {
            onClick();
          }
        }}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '0 6px',
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.45 : 1,
          pointerEvents: disabled ? 'none' : 'auto'
        }}
      >
        {icon}
      </div>
    );

    return [
      pageNavButton(
        'prev-page',
        prevDisabled,
        formatMessage({
          id: 'odc.components.DDLResultSet.PreviousPage',
          defaultMessage: '上一页'
        }),
        <UpOutlined />,
        () => goToPage(pageIndex - 1)
      ),
      <span key="page-meta" className={styles.pagination}>
        {formatMessage(
          {
            id: 'odc.components.DDLResultSet.PageIndexLabel',
            defaultMessage: '第 {page} 页'
          },
          { page: pageIndex }
        )}
        {rowRangeText ? ` ${rowRangeText}` : ''}
      </span>,
      pageNavButton(
        'next-page',
        nextDisabled,
        formatMessage({
          id: 'odc.components.DDLResultSet.NextPage',
          defaultMessage: '下一页'
        }),
        <DownOutlined />,
        () => goToPage(pageIndex + 1)
      )
    ];
  };

  // 按钮分组辅助函数
  const renderButtonGroup = (
    buttons: React.ReactNode[],
    isLastGroup = false
  ) => {
    const validButtons = buttons.filter(Boolean);
    if (validButtons.length === 0) return null;

    return (
      <>
        {validButtons}
        {!isLastGroup && <ToolbarDivider />}
      </>
    );
  };

  // 渲染所有按钮组
  const renderAllButtonGroups = () => {
    const buttonGroups = [
      { name: 'editing', buttons: getEditingButtons() },
      { name: 'tableDataEdit', buttons: getTableDataEditButtons() },
      { name: 'nonTableDataEdit', buttons: getNonTableDataEditButtons() },
      { name: 'action', buttons: getActionButtons() },
      { name: 'analysis', buttons: getAnalysisButtons() },
      { name: 'pagination', buttons: getPaginationButtons() }
    ];

    // 过滤出有内容的按钮组 - 确保按钮数组不为空且有有效元素
    const validGroups = buttonGroups.filter((group) => {
      if (!group.buttons || !Array.isArray(group.buttons)) return false;
      const validButtons = group.buttons.filter(Boolean);
      return validButtons.length > 0;
    });

    // 渲染按钮组，最后一个组不显示分隔符
    return validGroups.map((group, index) => {
      const isLastGroup = index === validGroups.length - 1;
      return (
        <React.Fragment key={group.name}>
          {renderButtonGroup(group.buttons, isLastGroup)}
        </React.Fragment>
      );
    });
  };

  return (
    <div
      style={{
        height: resultHeight,
        display: 'flex',
        flexDirection: 'column'
      }}
    >
      <Spin spinning={isPageBusy}>
        <Toolbar compact>
          <div className={styles.toolsLeft}>{renderAllButtonGroups()}</div>
          <div className={styles.toolsRight}>
            <span className={styles.limit}>
              {showPagination ||
              isTableData ||
              isViewData ||
              isMvViewData ||
              isShowLimit ? (
                <>
                  {formatMessage({
                    id: 'odc.components.DDLResultSet.PageSizeLabel',
                    defaultMessage: '每页行数'
                  })}
                  <BasicToolTip title={isEditing ? editGuardTip : undefined}>
                    <span style={{ display: 'inline-block', marginLeft: 8 }}>
                      <BasicInputNumber
                        value={limit || undefined}
                        disabled={isPageBusy || isEditing}
                        onInput={(v) => {
                          if (v == '' || isNil(v)) {
                            setLimit(0);
                          }
                        }}
                        size="small"
                        onChange={(v) => setLimit(Number(v) || 0)}
                        min={1}
                        max={maxPageSize}
                        precision={0}
                        placeholder={String(defaultPageSize)}
                        style={{
                          width: 70
                        }}
                        onPressEnter={() => {
                          confirmPageSize();
                        }}
                        onBlur={() => {
                          confirmPageSize();
                        }}
                      />
                    </span>
                  </BasicToolTip>
                </>
              ) : null}
              <SearchInput
                className={styles.search}
                placeholder={
                  formatMessage({
                    id: 'odc.components.DDLResultSet.EnterAKeyword',
                    defaultMessage: '请输入关键字'
                  })

                  // 请输入关键字
                }
                onChange={(e) => {
                  handleChangeSearchKey(e);
                }}
              />
            </span>
            <Popover
              // visible={true}
              content={
                <Checkbox.Group
                  value={columnsToDisplay.map((c) => c.key)}
                  onChange={(checkedValues) => {
                    setColumnsToDisplay(
                      columns.filter((column) => {
                        return checkedValues.includes(column.key);
                      })
                    );
                  }}
                  style={{
                    width: 400,
                    maxHeight: '500px',
                    overflowY: 'auto',
                    overflowX: 'hidden',
                    padding: 2 // 这个变量在样式上不是必须的，但是加上之后可以避免checkboxgroup高度抖动的问题
                  }}
                >
                  <Row>
                    {columns &&
                      columns.map((c) => (
                        <Col span={6} key={c.key}>
                          <Checkbox value={c.key}>
                            <span title={c.name} className={styles.column}>
                              {c.name}
                            </span>
                          </Checkbox>
                        </Col>
                      ))}
                  </Row>
                </Checkbox.Group>
              }
              title={formatMessage({
                id: 'workspace.window.sql.button.columnFilter.title',
                defaultMessage: '请选择要展示的列'
              })}
            >
              <ToolbarButton
                text={formatMessage({
                  id: 'workspace.window.sql.button.columnFilter',
                  defaultMessage: '列管理'
                })}
                icon={<FilterOutlined />}
              />
            </Popover>
            <ToolbarButton
              renderToParentElement
              disabled={!rows[selectedRowIdx]}
              text={formatMessage({
                id: 'workspace.window.sql.button.columnMode',
                defaultMessage: '列模式'
              })}
              icon={<BarsOutlined />}
              onClick={() => {
                setShowColumnMode(true);
              }}
            />
            {isMvViewData && <Sync session={session} />}
            {/**
             * 只有非编辑态并且注册了刷新函数，才能显示刷新
             */}
            {!isEditing && onRefresh ? (
              <ToolbarButton
                text={formatMessage({
                  id: 'workspace.window.session.button.refresh',
                  defaultMessage: '刷新'
                })}
                icon={<SyncOutlined />}
                onClick={onRefresh.bind(this, limit || 1000)}
              />
            ) : null}
          </div>
        </Toolbar>
      </Spin>
      <div className={styles.datagrid} ref={datagridContainerRef}>
        <ResultContext.Provider
          value={{
            rowKey: '_rowIndex',
            originColumns: columns,
            originRows: rows,
            sqlId,
            sessionId,
            isEditing,
            downloadObjectData,
            getDonwloadUrl,
            session,
            gridRef
          }}
        >
          <EditableTable
            ref={_editableRef}
            key={sqlId}
            gridRef={gridRef}
            rowKey="_rowIndex"
            minHeight={'100%'}
            initialColumns={columnsWithDiscrete}
            readonly={!isEditing}
            bordered={false}
            initialRows={rows}
            enableRowRecord={false}
            searchKey={searchKey}
            onRowsChange={handleEditPropertyInCell}
            onSelectChange={onSelectedChange}
            getContextMenuConfig={getContextMenuConfig}
            contextMenuRender={ResultSetContextMenu}
            enableFrozenRow={true}
            pasteFormatter={pasteFormatter}
            onCopy={handleResultSetCopy}
          />
          <ColumnModeModal
            visible={showColumnMode}
            onClose={() => {
              setShowColumnMode(false);
            }}
            setSelectedRowIndex={setSelectedRowIndex}
            columns={columnsToDisplay}
            selectedRow={filterRows?.[filterRowIdx]}
            currentIdx={filterRowIdx}
            total={filterRows?.length}
            useUniqueColumnName={useUniqueColumnName}
          />
        </ResultContext.Provider>
      </div>
      <StatusBar
        recordCount={rows?.length}
        fields={columnsToDisplay}
        selectedColumnKeys={selectedCellColumnsKey}
        columns={table?.columns}
        dbTotalDurationMicroseconds={dbTotalDurationMicroseconds}
        timer={timer}
      />
    </div>
  );
};
export default inject(
  'sqlStore',
  'settingStore',
  'guideCacheStore'
)(observer(DDLResultSet));
