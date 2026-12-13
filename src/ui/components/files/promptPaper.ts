import {arxivProvider} from '../../../adapters/api/arxiv';
import {openPrompt} from '../../primitives/dialogStore';

/** 统一的 arXiv 导入入口：文件管理的资料库使用。 */
export function promptPaper(
  onSubmit: (value: string) => void,
  initialValue = '',
) {
  openPrompt({
    title: '导入 arXiv 论文',
    prompt: {
      placeholder: '论文链接或编号',
      initialValue: initialValue.trim(),
      submitText: '打开',
      validate: value =>
        arxivProvider.resolve(value)
          ? undefined
          : '请输入有效的 arXiv 链接或论文编号。',
      onSubmit,
    },
  });
}
