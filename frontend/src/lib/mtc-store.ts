import { create } from 'zustand';
import type { Role, TradeRecord } from './mtc-data';
type State = {
 role: Role; dark: boolean; collapsed: boolean; additions: TradeRecord[]; overrides: Record<string, string>;
 setRole: (role: Role) => void; toggleDark: () => void; toggleSidebar: () => void; addRecord: (record: TradeRecord) => void; setStatus: (id: string, status: string) => void;
};
export const useTradeStore = create<State>((set) => ({
 role: 'Super Admin', dark: false, collapsed: false, additions: [], overrides: {},
 setRole: (role) => set({ role, additions: [], overrides: {} }), toggleDark: () => set((s) => ({ dark: !s.dark })), toggleSidebar: () => set((s) => ({ collapsed: !s.collapsed })),
 addRecord: (record) => set((s) => ({ additions: [record, ...s.additions] })), setStatus: (id, status) => set((s) => ({ overrides: { ...s.overrides, [id]: status } })),
}));
