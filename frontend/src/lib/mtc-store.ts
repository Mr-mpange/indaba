import { create } from 'zustand';
import type { Role, TradeRecord } from './mtc-data';
type State = {
 role: Role; dark: boolean; collapsed: boolean; copilotOpen: boolean; additions: TradeRecord[]; overrides: Record<string, string>;
 setRole: (role: Role) => void; toggleDark: () => void; toggleSidebar: () => void; setCopilot: (open: boolean) => void; addRecord: (record: TradeRecord) => void; setStatus: (id: string, status: string) => void;
};
export const useTradeStore = create<State>((set) => ({
 role: 'Super Administrator', dark: false, collapsed: false, copilotOpen: false, additions: [], overrides: {},
 setRole: (role) => set({ role, additions: [], overrides: {}, copilotOpen: false }), toggleDark: () => set((s) => ({ dark: !s.dark })), toggleSidebar: () => set((s) => ({ collapsed: !s.collapsed })), setCopilot: (copilotOpen) => set({ copilotOpen }),
 addRecord: (record) => set((s) => ({ additions: [record, ...s.additions] })), setStatus: (id, status) => set((s) => ({ overrides: { ...s.overrides, [id]: status } })),
}));
