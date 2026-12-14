import { io } from 'socket.io-client';

export const socket = io({ autoConnect: false, reconnection: true });
export async function api(url, { token, body, method, ...opts } = {}) {
  const response = await fetch(url, {
    ...opts, method: method || (body ? 'POST' : 'GET'),
    headers: { ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Сервер недоступен. Проверьте соединение.');
  return data;
}
export function serverAddress(value) {
  const raw = value.trim();
  if (!raw) return window.location.origin;
  const url = new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !url.hostname || /[\s]/.test(raw)) throw new Error('Введите IP ведущего, например 26.10.20.30:3000.');
  if (!url.port && url.protocol === 'http:' && /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)) url.port = '3000';
  return url.origin;
}
export const scoreText = n => n.toLocaleString('ru-RU');
export const initials = name => name.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
export const timeText = at => new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
