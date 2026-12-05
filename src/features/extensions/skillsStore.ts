import {create} from 'zustand';
import type {Skill} from '../../domain/skills/types';
import {loadSkills} from './skillCatalog';

interface SkillsState {
  /** 由 skills/ 下 SKILL.md 推导的目录，供工具提示词与读取权限使用。 */
  skills: Skill[];
  /** 启动时加载；失败时保留空目录。 */
  hydrate: () => Promise<void>;
  /** Skill 文件变化后静默刷新，返回最新目录。 */
  refresh: () => Promise<Skill[]>;
}

export const useSkillsStore = create<SkillsState>()((set, get) => ({
  skills: [],

  hydrate: async () => {
    try {
      set({skills: await loadSkills()});
    } catch {
      // 读取失败时不阻塞启动；后续写入会再次触发刷新。
    }
  },

  refresh: async () => {
    try {
      const skills = await loadSkills();
      set({skills});
      return skills;
    } catch {
      return get().skills;
    }
  },
}));
