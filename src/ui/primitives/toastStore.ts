import {create} from 'zustand';
import {TOAST_DURATION_MS} from '../../config/appConfig';

interface ToastState {
  message?: string;
}

export const useToastStore = create<ToastState>(() => ({}));

let timer: ReturnType<typeof setTimeout> | undefined;

/** 一次性轻提示；连续调用时只保留最后一条。 */
export function showToast(message: string) {
  clearTimeout(timer);
  useToastStore.setState({message});
  timer = setTimeout(() => {
    timer = undefined;
    useToastStore.setState({message: undefined});
  }, TOAST_DURATION_MS);
}
