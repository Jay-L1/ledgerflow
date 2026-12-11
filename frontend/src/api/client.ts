import { FileItem } from '../types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T = any>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (!(init?.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      ...headers,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });
  if (!res.ok) {
    let msg = `请求失败 (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(msg, res.status);
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return res.json();
  }
  return res as unknown as T;
}

export async function uploadFile(file: File): Promise<FileItem> {
  const fd = new FormData();
  fd.append('file', file);
  return apiFetch<FileItem>('/api/files/upload', {
    method: 'POST',
    body: fd,
  });
}

export function fmtMoney(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  if (Number.isNaN(n)) return '¥0.00';
  const neg = n < 0;
  return `${neg ? '-¥' : '¥'}${Math.abs(n).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function fmtPercent(val: string | number | null | undefined, multiply100 = false): string {
  if (val === null || val === undefined || val === '') return '—';
  const n = Number(val) * (multiply100 ? 100 : 1);
  if (Number.isNaN(n)) return '—';
  return `${n.toFixed(1)}%`;
}

export function fmtDate(val?: string | null): string {
  if (!val) return '—';
  return val.slice(0, 10);
}

export function parseJSON<T>(raw: string | undefined | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
