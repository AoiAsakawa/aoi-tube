import { create } from 'zustand';

export type ToastLevel = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
	id: number;
	level: ToastLevel;
	text: string;
}

interface ToastState {
	items: ToastItem[];
	push: (level: ToastLevel, text: string, durationMs?: number) => void;
	dismiss: (id: number) => void;
}

let nextId = 1;

export const useToastStore = create<ToastState>(set => ({
	items: [],
	push: (level, text, durationMs = 3500) => {
		const id = nextId++;
		set(s => ({ items: [...s.items.slice(-4), { id, level, text }] }));
		if (durationMs > 0 && typeof window !== 'undefined') {
			window.setTimeout(() => {
				set(s => ({ items: s.items.filter(item => item.id !== id) }));
			}, durationMs);
		}
	},
	dismiss: id => set(s => ({ items: s.items.filter(item => item.id !== id) })),
}));

export const toast = {
	success: (text: string, durationMs?: number) =>
		useToastStore.getState().push('success', text, durationMs),
	error: (text: string, durationMs?: number) =>
		useToastStore.getState().push('error', text, durationMs),
	info: (text: string, durationMs?: number) =>
		useToastStore.getState().push('info', text, durationMs),
	warning: (text: string, durationMs?: number) =>
		useToastStore.getState().push('warning', text, durationMs),
};
