/**
 * EventManager — 轻量类型化事件总线
 * 负责场景模块与 HUD 之间的解耦通信。
 */

export type Lang = 'zh' | 'en';

export interface EventMap {
  'anomaly:state': { state: number; label: string }; // 0 dormant / 1 active / 2 resonance
  'charset:change': void;
  lang: Lang;
  'meteor:spawn': { id: number };
  'meteor:collapse': { id: number };
  'moon:pulse': { x: number; y: number };
  'meteor:gone': void;
  'beam:level': number;
  toast: string;
  reset: void;
  escape: void;
  resize: void;
}

type Handler<T> = (payload: T) => void;

export class EventManager {
  private map = new Map<keyof EventMap, Set<Handler<never>>>();

  on<K extends keyof EventMap>(type: K, fn: Handler<EventMap[K]>): () => void {
    let set = this.map.get(type);
    if (!set) {
      set = new Set();
      this.map.set(type, set);
    }
    set.add(fn as Handler<never>);
    return () => set!.delete(fn as Handler<never>);
  }

  emit<K extends keyof EventMap>(type: K, ...args: EventMap[K] extends void ? [] : [EventMap[K]]): void {
    const set = this.map.get(type);
    if (!set) return;
    for (const fn of set) {
      (fn as Handler<unknown>)(args[0]);
    }
  }
}

export const events = new EventManager();
