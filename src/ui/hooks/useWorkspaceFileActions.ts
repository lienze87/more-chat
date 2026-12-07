import {useCallback, useEffect, useRef, useState} from 'react';
import {FILE_BROWSER_LIMITS} from '../../config/appConfig';
import {Platform} from 'react-native';
import {describeError} from '../../adapters/api/errors';
import {exportFile} from '../../adapters/files/exportFile';
import {copyText} from '../../adapters/platform/clipboard';
import {
  DeleteScopeChangedError,
  deletePath,
  planDeletion,
  type FileToolWorkspace,
} from '../../features/extensions/fileOperations';
import {skillPathParts} from '../../features/extensions/filePaths';
import {isSkillManifestPath} from '../../features/extensions/skillFile';
import {mimeTypeForKind, previewKind} from '../../features/files/fileKinds';
import {
  renameFile,
  renameTarget,
  type BrowserEntry,
} from '../../features/files/workspaceBrowser';
import {
  openActionMenu,
  openPrompt,
  showAlert,
  type DialogButton,
} from '../primitives/dialogStore';

export interface WorkspaceFileActionsOptions {
  workspace: FileToolWorkspace;
  reload: () => void;
  openEntry: (entry: BrowserEntry) => void;
}

// Web 端没有系统分享，exportFile 实际触发浏览器下载。
const shareLabel = Platform.OS === 'web' ? '下载文件' : '分享文件';
const shareFailedLabel = Platform.OS === 'web' ? '下载失败' : '分享失败';

/** 文件条目的操作菜单：打开、分享、复制路径、重命名和删除。 */
export function useWorkspaceFileActions({
  workspace,
  reload,
  openEntry,
}: WorkspaceFileActionsOptions) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(noticeTimer.current), []);

  const busyRef = useRef(false);

  const perform = useCallback(
    async (title: string, action: () => Promise<void>, refresh = true) => {
      if (busyRef.current) {
        return;
      }
      busyRef.current = true;
      setBusy(true);
      try {
        await action();
      } catch (error) {
        showAlert(title, describeError(error));
      } finally {
        busyRef.current = false;
        setBusy(false);
        if (refresh) {
          reload();
        }
      }
    },
    [reload],
  );

  const copyEntryPath = useCallback(async (entry: BrowserEntry) => {
    try {
      await copyText(entry.path);
      clearTimeout(noticeTimer.current);
      setNotice('已复制路径');
      noticeTimer.current = setTimeout(
        () => setNotice(undefined),
        FILE_BROWSER_LIMITS.noticeMs,
      );
    } catch (error) {
      showAlert('复制失败', describeError(error));
    }
  }, []);

  const shareEntry = useCallback(
    (entry: BrowserEntry) => {
      void perform(
        shareFailedLabel,
        async () => {
          const content = await workspace.read(entry.path);
          if (content === undefined) {
            throw new Error('文件已不存在。');
          }
          const kind = entry.kind ?? previewKind(entry.path);
          await exportFile({
            name: entry.name,
            content,
            mime: mimeTypeForKind(kind, entry.path),
            encoding: kind === 'image' ? 'base64' : 'utf8',
          });
        },
        false,
      );
    },
    [perform, workspace],
  );

  const renameEntry = useCallback(
    (entry: BrowserEntry) => {
      openPrompt({
        title: '重命名',
        message: entry.name,
        prompt: {
          label: '新文件名',
          initialValue: entry.name,
          placeholder: '文件名',
          validate: value => {
            try {
              renameTarget(entry.path, value);
            } catch (error) {
              return describeError(error);
            }
          },
          submitText: '保存',
          onSubmit: value => {
            void perform('重命名失败', async () => {
              await renameFile(workspace, entry.path, value);
            });
          },
        },
      });
    },
    [perform, workspace],
  );

  const removeEntry = useCallback(
    (entry: BrowserEntry) => {
      // 删除清单文件等于删除整个 Skill，确认文案要说明会连同参考文件一起删除。
      const skill = isSkillManifestPath(entry.path)
        ? skillPathParts(entry.path)
        : null;
      const recursive = entry.type === 'directory' || skill !== null;
      const target = {path: entry.path, recursive};

      function confirm(paths: readonly string[], changed = false) {
        const buttons: DialogButton[] = [
          {text: '取消', style: 'cancel'},
          {
            text: '删除',
            style: 'destructive',
            onPress: () => {
              void perform('删除失败', async () => {
                try {
                  await deletePath(
                    target,
                    workspace,
                    new AbortController().signal,
                    paths,
                  );
                } catch (error) {
                  if (error instanceof DeleteScopeChangedError) {
                    confirm(error.paths, true);
                    return;
                  }
                  throw error;
                }
              });
            },
          },
        ];
        const message = skill
          ? `将删除 Skill「${skill.name}」及其 ${paths.length} 个文件，且不可恢复。`
          : recursive
            ? `将删除「${entry.name}」内的 ${paths.length} 个文件（含子文件夹），且不可恢复。`
            : `将删除「${entry.name}」，且不可恢复。`;
        showAlert(
          skill ? '删除 Skill' : recursive ? '删除文件夹' : '删除文件',
          changed ? `待删除的文件已变化。请重新确认。\n${message}` : message,
          buttons,
        );
      }

      void planDeletion(target, workspace)
        .then(paths => confirm(paths))
        .catch(error => showAlert('无法删除', describeError(error)));
    },
    [perform, workspace],
  );

  const openMore = useCallback(
    (entry: BrowserEntry) => {
      const actions: DialogButton[] = [
        {text: '打开', onPress: () => openEntry(entry)},
        ...(entry.type === 'file'
          ? [{text: shareLabel, onPress: () => shareEntry(entry)}]
          : []),
        {text: '复制路径', onPress: () => copyEntryPath(entry)},
        ...(entry.type === 'file'
          ? [{text: '重命名', onPress: () => renameEntry(entry)}]
          : []),
        {
          text: '删除',
          style: 'destructive',
          onPress: () => removeEntry(entry),
        },
      ];
      openActionMenu(entry.name, actions);
    },
    [copyEntryPath, openEntry, removeEntry, renameEntry, shareEntry],
  );

  return {busy, notice, openMore};
}
