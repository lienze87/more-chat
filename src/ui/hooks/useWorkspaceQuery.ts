import {useCallback, useState} from 'react';
import {useFocusEffect} from '@react-navigation/native';

type Result<T> =
  | {status: 'error'; error: unknown}
  | {status: 'ready'; value: T};

export function useWorkspaceQuery<T>(load: () => Promise<T>) {
  const [revision, setRevision] = useState(0);
  const [response, setResponse] = useState<{
    load: typeof load;
    revision: number;
    result: Result<T>;
  }>();

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const query = async () => {
        let result: Result<T>;
        try {
          result = {status: 'ready', value: await load()};
        } catch (error) {
          result = {status: 'error', error};
        }
        if (active) {
          setResponse({load, revision, result});
        }
      };
      void query();
      return () => {
        active = false;
      };
    }, [load, revision]),
  );

  const current =
    response?.load === load && response.revision === revision
      ? response
      : undefined;
  // 同一查询的刷新（revision 变化）保留旧结果，避免列表闪空；
  // 换查询（例如进入另一个目录）仍显示加载状态。
  const keepPrevious =
    !current && response?.load === load && response.result.status === 'ready'
      ? response
      : undefined;

  return {
    result: current
      ? current.result
      : keepPrevious
        ? keepPrevious.result
        : ({status: 'loading'} as const),
    /** 下拉刷新等“保留旧数据重新加载”的状态。 */
    refreshing: keepPrevious !== undefined,
    /** 上一次成功加载的结果；刷新或换查询时可用于避免列表闪空。 */
    lastValue:
      response?.result.status === 'ready' ? response.result.value : undefined,
    reload: () => setRevision(value => value + 1),
  };
}
